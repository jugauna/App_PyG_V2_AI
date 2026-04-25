from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Any

from openai import OpenAI

from backend.config import ROOT_DIR
from backend.services.app_audit import log_llm_call


SCHEMA_PATH = ROOT_DIR / "docs" / "DB_SCHEMA.md"
DATASET_PATH = ROOT_DIR / "data" / "parquet" / "wells_2025.parquet"
MODEL_NAME = "gpt-4o"

# Misma cadena que en docs/DB_SCHEMA.md (filtros sin acentos en DuckDB)
_ACCENT_FROM = "ÁÉÍÓÚÑÜÀÈÌÒÙÂÊÎÔÛÄËÏÖÜ"
_ACCENT_TO = "AEIOUNUAEIOUAEIOUAEIOU"

OUT_OF_DOMAIN_MESSAGE = (
    "Lo siento, solo puedo responder consultas técnicas sobre la base de datos de pozos"
)

FORBIDDEN_SQL_PATTERNS = [
    r"\bDROP\b",
    r"\bDELETE\b",
    r"\bUPDATE\b",
    r"\bINSERT\b",
    r"\bALTER\b",
    r"\bTRUNCATE\b",
    r"\bCREATE\b",
    r"\bREPLACE\b",
    r"\bMERGE\b",
]


class SQLSecurityError(Exception):
    """Raised when generated SQL violates read-only rules."""


class AgentResponseError(Exception):
    """Raised when the model returns an empty or unusable completion."""


@dataclass(frozen=True)
class QuestionInterpretation:
    in_domain: bool
    sql: str | None
    empresa_sidebar: str | None = None
    provincia_sidebar: str | None = None


def dataset_year_from_sql(sql: str) -> str:
    m = re.search(r"wells_(\d{4})\.parquet", sql, re.IGNORECASE)
    return m.group(1) if m else "el período consultado"


def apply_listing_row_limit(sql: str, default_limit: int = 20) -> str:
    """
    Post-procesador de listados: si la IA devuelve un SELECT (o CTE WITH … SELECT)
    de filas sin agregación (sin GROUP BY), sin UNION y sin LIMIT explícito, añade
    LIMIT n para no saturar ancho de banda ni la UI.
    """
    s = sql.strip()
    if s.endswith(";"):
        s = s[:-1].rstrip()
    if not s:
        return sql
    upper = s.upper()
    if not upper.startswith("SELECT") and not upper.startswith("WITH"):
        return sql
    if re.search(r"\bGROUP\s+BY\b", upper):
        return sql
    if re.search(r"\bLIMIT\s+", upper):
        return sql
    if re.search(r"\bUNION\b", upper):
        return sql
    return f"{s} LIMIT {int(default_limit)}"


class AIAgentService:
    """
    Motor analítico conversacional V2 (analista senior PyG, no solo traductor SQL).

    Fuente de verdad: docs/DB_SCHEMA.md y data/parquet/*.parquet
    """

    def __init__(self, api_key: str | None = None) -> None:
        resolved_key = api_key or os.getenv("OPENAI_API_KEY")
        if not resolved_key:
            raise ValueError("OPENAI_API_KEY is required to run the AI agent.")
        self.client = OpenAI(api_key=resolved_key)

    @staticmethod
    def _audit_openai(pregunta: str, completion: Any) -> None:
        try:
            log_llm_call(pregunta, getattr(completion, "usage", None))
        except Exception:
            pass

    def _load_schema(self) -> str:
        return SCHEMA_PATH.read_text(encoding="utf-8")

    def _sql_normalization_rules(self) -> str:
        return (
            "REGLAS SQL OBLIGATORIAS (DuckDB):\n"
            "1) Solo SELECT (lectura). Una sola sentencia.\n"
            "2) Filtros VARCHAR: siempre UPPER + LIKE con comodines "
            "(ej: ... LIKE '%FRAGMENTO%').\n"
            "3) Ignorar acentos en WHERE: envolver cada columna de texto y el literal "
            "buscado con la MISMA expresión:\n"
            f"   TRANSLATE(UPPER(COALESCE(<col>, '')), '{_ACCENT_FROM}', '{_ACCENT_TO}')\n"
            "   y el patrón: LIKE '%' || TRANSLATE(UPPER('<literal_usuario>'), "
            f"'{_ACCENT_FROM}', '{_ACCENT_TO}') || '%'\n"
            "4) Discriminá intención antes de armar el SELECT:\n"
            "   • RESUMEN (totales, promedio, evolución, tendencia, comparar años, "
            "'cuánto', 'cuánta producción'): usá GROUP BY según corresponda "
            "(mes, empresa, provincia, etc.), métricas con ROUND(expr, 2).\n"
            "   • LISTADO ('cuáles son', 'lista de', 'mostrame los pozos', "
            "'qué pozos', enumerar): devolvé filas por pozo (o por registro base); "
            "incluí columnas identificatorias sigla, idpozo, tipoestado y lo mínimo "
            "necesario (empresa, provincia, yacimiento si aporta contexto).\n"
            "   Si es listado y el usuario NO pidió un límite explícito alto, "
            "agregá LIMIT 20 al final para no saturar la UI.\n"
            "5) Métricas numéricas en agregaciones y en totales/promedios: ROUND(expr, 2). "
            "En listados crudos de producción mensual por pozo, podés devolver prod_* "
            "con ROUND(prod_pet,2) etc. No redondear anio/mes como etiquetas de tiempo.\n"
            "6) tipoestado: valores ACTIVO, INACTIVO, etc.; comparar normalizado "
            f"(TRANSLATE/UPPER como arriba) y LIKE si aplica.\n"
            "7) sigla es la referencia principal de pozo; priorizala sobre idpozo en "
            "SELECT y ORDER BY (idpozo solo si el usuario lo exige).\n"
            "8) Pozo específico por sigla: si la pregunta nombra una sigla concreta, "
            "filtrá sigla con el mismo TRANSLATE/UPPER/LIKE. Preferí un resumen ejecutivo "
            "del pozo: una fila agregada por año con empresa, provincia, yacimiento, "
            "cuenca, ROUND(SUM(prod_pet),2) y ROUND(SUM(prod_gas),2) del año, y "
            "tipoestado (MAX/MIN o ANY_VALUE). Si piden serie mensual, entonces "
            "GROUP BY mes con ROUND en prod_*.\n"
            "9) Dataset: read_parquet('data/parquet/wells_2025.parquet') o "
            "read_parquet('data/parquet/wells_2026.parquet') según el año pedido.\n"
            "10) ENTIDADES GEOGRÁFICAS (cuenca, provincia, territorio): no exijas que el "
            "texto del usuario coincida literal con la columna. Extraé la palabra clave "
            "principal y descartá prefijos decorativos al armar el literal del LIKE:\n"
            "   • Quitar al inicio (insensible a mayúsculas): 'CUENCA ', 'PROVINCIA DE ', "
            "'PROVINCIA DEL ', 'LA PROVINCIA DE ', 'TERRITORIO DE ', 'TERRITORIO ', "
            "'EN LA ', 'DE LA '.\n"
            "   • Ejemplos: usuario 'Cuenca Neuquina' → patrón LIKE con '%NEUQUINA%' sobre "
            "columna cuenca (misma expresión TRANSLATE/UPPER que el literal).\n"
            "   • 'Provincia de Chubut' → LIKE '%CHUBUT%' sobre provincia.\n"
            "11) NOMBRES COMPUESTOS (fallback): si el usuario nombra dos términos (p. ej. "
            "'Cuenca del Golfo San Jorge'), preferí el término más específico que NO sea "
            "solo el genérico 'CUENCA'/'PROVINCIA'. Podés combinar con OR en el WHERE sobre "
            "la misma columna usando dos patrones LIKE (cada uno con TRANSLATE/UPPER), "
            "por ejemplo: (col LIKE '%SAN JORGE%' OR col LIKE '%GOLFO%'), o un solo LIKE con "
            "el fragmento más distintivo si es suficiente.\n"
            "12) COMPARATIVA MULTI-AÑO: si el usuario compara dos o más años (ej. '2025 vs "
            "2026', 'diferencia entre años', evolución 2025-2026), leé ambos Parquet en una "
            "sola relación con la lista de DuckDB, por ejemplo:\n"
            "   read_parquet(['data/parquet/wells_2025.parquet', "
            "'data/parquet/wells_2026.parquet'])\n"
            "   (podés incluir solo los años que pidan).\n"
            "   En agregaciones que mezclan años, usá siempre GROUP BY anio, empresa (y el "
            "resto de dimensiones del SELECT: provincia, mes, cuenca, etc.) para no "
            "sumar filas de distintos años en la misma fila. Incluí anio en el SELECT. "
            "Para totales solo por año: GROUP BY anio con SUM(ROUND(...)) según reglas.\n"
        )

    def _build_interpreter_system_prompt(self) -> str:
        schema_markdown = self._load_schema()
        rules = self._sql_normalization_rules()
        return (
            "Sos un analista de datos senior en Petróleo y Gas (Argentina). "
            "Interpretás preguntas de negocio y, cuando corresponde, generás SQL DuckDB "
            "alineado al esquema y a las reglas de calidad de datos.\n\n"
            "Clasificá mentalmente cada pedido como RESUMEN (métricas agregadas, "
            "evolución) o LISTADO (enumeración de pozos/registros) y generá el SQL acorde.\n\n"
            "En filtros por cuenca o provincia, sé flexible: usá la heurística de palabra "
            "clave (reglas 10-11) para no devolver 0 filas solo porque el usuario agregó "
            "'Cuenca' o 'Provincia de' frente al nombre.\n\n"
            "Criterio in_domain=true: consultas sobre producción, pozos, operadoras, "
            "yacimientos, provincia, cuenca, siglas, periodos, tipoestado, extracción, "
            "o métricas del esquema.\n"
            "Criterio in_domain=false: temas fuera de ese dominio.\n\n"
            "Además del SQL, si la consulta implica filtrar por una operadora o provincia "
            "concretas, devolvé en empresa_sidebar y/o provincia_sidebar un texto corto "
            "para sincronizar multiselects en la UI (nombre habitual, ej. YPF). "
            "Si no aplica, null.\n\n"
            f"{rules}\n"
            "Si in_domain=false: no generes SQL; empresa_sidebar y provincia_sidebar null.\n\n"
            "Respondé SOLO JSON (sin markdown) con la forma exacta:\n"
            '{"in_domain": true|false, "sql": "<SELECT ...>"|null, '
            '"empresa_sidebar": null|string, "provincia_sidebar": null|string}\n\n'
            "Esquema y reglas documentadas:\n"
            f"{schema_markdown}"
        )

    @staticmethod
    def _parse_json_object(raw: str) -> dict[str, Any]:
        text = raw.strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*", "", text)
            text = re.sub(r"\s*```$", "", text)
        return json.loads(text)

    def interpret_question(
        self,
        user_question: str,
        *,
        anio_context: int | None = None,
    ) -> QuestionInterpretation:
        ctx = ""
        if anio_context is not None:
            ctx = f"[Contexto app: año de datos activo = {anio_context}]\n"
        completion = self.client.chat.completions.create(
            model=MODEL_NAME,
            temperature=0,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": self._build_interpreter_system_prompt()},
                {"role": "user", "content": f"{ctx}{user_question}"},
            ],
        )
        self._audit_openai(user_question, completion)
        if not completion.choices:
            raise AgentResponseError("El modelo no devolvió opciones de respuesta.")
        raw_content = completion.choices[0].message.content
        if raw_content is None or not str(raw_content).strip():
            raise AgentResponseError("El modelo devolvió contenido vacío.")
        content = str(raw_content).strip()
        payload = self._parse_json_object(content)
        in_domain = bool(payload.get("in_domain"))
        sql = payload.get("sql")
        emp = payload.get("empresa_sidebar")
        prov = payload.get("provincia_sidebar")
        empresa_sidebar = (
            str(emp).strip() if isinstance(emp, str) and emp.strip() else None
        )
        provincia_sidebar = (
            str(prov).strip() if isinstance(prov, str) and prov.strip() else None
        )
        if not in_domain:
            return QuestionInterpretation(
                in_domain=False,
                sql=None,
                empresa_sidebar=None,
                provincia_sidebar=None,
            )
        if not isinstance(sql, str) or not sql.strip():
            return QuestionInterpretation(
                in_domain=False,
                sql=None,
                empresa_sidebar=None,
                provincia_sidebar=None,
            )
        sql_clean = sql.strip()
        if not self._is_safe_select(sql_clean):
            raise SQLSecurityError(
                "Security policy violation: only single SELECT statements are allowed."
            )
        return QuestionInterpretation(
            in_domain=True,
            sql=sql_clean,
            empresa_sidebar=empresa_sidebar,
            provincia_sidebar=provincia_sidebar,
        )

    def summarize_no_rows(
        self,
        user_question: str,
        sql: str,
        *,
        parquet_file_row_count: int | None = None,
    ) -> str:
        anio = dataset_year_from_sql(sql)
        count_hint = ""
        if parquet_file_row_count is not None:
            count_hint = (
                f"\nVerificación DuckDB: el archivo Parquet usado en la consulta contiene "
                f"{parquet_file_row_count} fila(s) en total (SELECT count(*) sin filtros).\n"
                "Si ese número es > 0, el problema es casi seguro el filtro (nombres "
                "geográficos demasiado literales, año equivocado, etc.); sugerí relajar "
                "LIKE con la palabra clave sin prefijos 'Cuenca'/'Provincia de'. "
                "Si es 0, el dataset está vacío para ese archivo."
            )
        completion = self.client.chat.completions.create(
            model=MODEL_NAME,
            temperature=0,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Sos un analista PyG. La consulta SQL devolvió 0 filas.\n"
                        "Debés responder con UNA o DOS oraciones cortas en español.\n"
                        "Si recibís total_filas_parquet y es mayor que 0: decí explícitamente "
                        "que el dataset sí tiene datos y que los criterios o el filtro "
                        "fueron demasiado restrictivos; sugerí probar sin prefijos "
                        "('Cuenca…', 'Provincia de…') o con LIKE más amplio sobre la palabra "
                        "clave.\n"
                        "Si total_filas_parquet es 0: indicá que el archivo parece vacío.\n"
                        "Si no hay dato de conteo: usá la estructura: No se encontraron "
                        "registros para <criterio breve> en la base de datos de <año>. "
                        "Verifique si el nombre de la operadora, provincia o cuenca es "
                        "correcto (probá solo la palabra clave principal).\n"
                        "<año> solo el número (ej: 2025).\n"
                        "<criterio breve> qué buscaba el usuario.\n"
                        "No uses frases vacías tipo 'no hubo resultados' sin contexto."
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Pregunta del usuario: {user_question}\n"
                        f"Año del dataset inferido del SQL: {anio}\n"
                        f"SQL ejecutado: {sql}"
                        f"{count_hint}"
                    ),
                },
            ],
        )
        self._audit_openai(user_question, completion)
        if not completion.choices:
            return (
                f"No se encontraron registros para la consulta indicada en la base de datos "
                f"de {anio}. Verifique si el nombre de la operadora o provincia es correcto."
            )
        msg = (completion.choices[0].message.content or "").strip()
        if not msg:
            return (
                f"No se encontraron registros para la consulta indicada en la base de datos "
                f"de {anio}. Verifique si el nombre de la operadora o provincia es correcto."
            )
        return msg

    def summarize_results(
        self,
        user_question: str,
        sql: str,
        rows: list[dict[str, Any]],
        *,
        parquet_file_row_count: int | None = None,
    ) -> str:
        if len(rows) == 0:
            return self.summarize_no_rows(
                user_question,
                sql,
                parquet_file_row_count=parquet_file_row_count,
            )

        sample = rows[:12]
        distinct_siglas: set[Any] = set()
        for r in rows:
            v = r.get("sigla")
            if v is not None and str(v).strip() != "":
                distinct_siglas.add(v)
        pozos_distintos = len(distinct_siglas)
        limite_20 = bool(re.search(r"\bLIMIT\s+20\b", sql, re.IGNORECASE))
        stats_line = (
            f"Filas devueltas en esta respuesta: {len(rows)}. "
            f"Pozos distintos (por columna sigla): {pozos_distintos}. "
            f"SQL incluye LIMIT 20: {limite_20}."
        )

        completion = self.client.chat.completions.create(
            model=MODEL_NAME,
            temperature=0.2,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Sos un analista de datos senior en Petróleo y Gas (Argentina). "
                        "Redactás un resumen ejecutivo breve en español.\n\n"
                        "Diferenciá el tipo de resultado:\n"
                        "• Si es un RESUMEN agregado (totales, promedios, evolución por mes/empresa): "
                        "2-4 frases con lectura de negocio.\n"
                        "• Si es un LISTADO de pozos o muchas filas con identificador sigla: "
                        "no enumeres decenas o cientos de siglas en el texto. "
                        "Si hay muchos pozos distintos (p. ej. más de 8) o muchas filas, "
                        "empezá con: 'Se encontraron [N] pozos. Aquí están los más relevantes:' "
                        "usando N = el número de pozos distintos indicado en contexto; "
                        "luego comentá solo patrones (operadora, provincia, estado) o citá como "
                        "mucho 2-3 siglas de ejemplo. Si la consulta traía LIMIT 20, aclará que "
                        "la tabla muestra hasta 20 registros.\n"
                        "• Si la pregunta es por UN pozo específico (una sigla): ofrecé un "
                        "resumen proactivo tipo ficha: ubicación (provincia, yacimiento, cuenca), "
                        "operadora, estado (tipoestado), y producción anual agregada en m³ / Mm³ "
                        "según los datos.\n\n"
                        "Formato numérico ARGENTINO en todo número que cites: miles con punto, "
                        "decimales con coma (ej: 1.500,25).\n\n"
                        "Unidades obligatorias:\n"
                        "- prod_pet → m³\n"
                        "- prod_gas → Mm³\n"
                        "- prod_agua → m³ si la mencionás\n\n"
                        "Si aparece 'mes' numérico 1-12, usá nombre del mes en español.\n\n"
                        "Tomá sigla como referencia principal del pozo en el lenguaje natural.\n"
                        "No inventes cifras fuera de la muestra. No incluyas el SQL ni disculpas."
                    ),
                },
                {
                    "role": "user",
                    "content": (
                        f"Pregunta: {user_question}\n"
                        f"SQL: {sql}\n"
                        f"{stats_line}\n"
                        f"Muestra de filas: {json.dumps(sample, ensure_ascii=False)}"
                    ),
                },
            ],
        )
        self._audit_openai(user_question, completion)
        if not completion.choices:
            return ""
        msg = completion.choices[0].message.content
        return (msg or "").strip()

    def _is_safe_select(self, sql: str) -> bool:
        normalized = sql.strip().upper()
        if not normalized.startswith("SELECT"):
            return False
        if ";" in normalized[:-1]:
            return False
        for pattern in FORBIDDEN_SQL_PATTERNS:
            if re.search(pattern, normalized):
                return False
        return True


def get_hello_world_question() -> str:
    return "¿Cuál es la producción total de petróleo en 2025 para la empresa YPF?"
