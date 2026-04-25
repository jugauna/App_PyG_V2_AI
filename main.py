from __future__ import annotations

import json
import math
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import duckdb
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from openai import APIError
from pydantic import BaseModel, Field

from backend.logging_setup import configure_logging, get_chat_logger
from backend.services.ai_agent import (
    AgentResponseError,
    AIAgentService,
    OUT_OF_DOMAIN_MESSAGE,
    SQLSecurityError,
    apply_listing_row_limit,
    dataset_year_from_sql,
)
from backend.services.app_audit import get_insights_stats

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
os.chdir(BASE_DIR)

configure_logging()
_chat_log = get_chat_logger()


@asynccontextmanager
async def _app_lifespan(app: FastAPI):
    _chat_log.info(
        "startup: GET /api/insights/stats registrado; docs http://127.0.0.1:8000/docs",
    )
    yield


app = FastAPI(title="App PyG V2 API", version="2.0.0", lifespan=_app_lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_agent: AIAgentService | None = None


def get_agent() -> AIAgentService:
    global _agent
    if _agent is None:
        try:
            _agent = AIAgentService()
        except ValueError as exc:
            raise HTTPException(
                status_code=503,
                detail="Falta OPENAI_API_KEY en .env (o está vacía).",
            ) from exc
    return _agent


class ChatQueryRequest(BaseModel):
    pregunta: str = Field(..., min_length=1)
    anio: int | None = Field(
        default=None,
        ge=2025,
        le=2026,
        description="Año del dataset (opcional; guía al modelo como en la app principal).",
    )


class ChatQueryResponse(BaseModel):
    resultado: list[dict] | None
    sql_generado: str | None
    mensaje_ia: str
    well_siglas: list[str] = Field(default_factory=list)
    empresa_sidebar: str | None = None
    provincia_sidebar: str | None = None


class FilterOptionsResponse(BaseModel):
    empresas: list[str]
    provincias: list[str]


class MapPointRow(BaseModel):
    sigla: str
    latitud: float
    longitud: float


class InsightLogRow(BaseModel):
    fecha: str
    pregunta: str
    tokens_prompt: int
    tokens_completion: int
    costo_estimado_usd: float


class InsightsStatsResponse(BaseModel):
    total_consultas: int
    total_tokens: int
    gasto_total_usd: float
    ultimas_consultas: list[InsightLogRow]


def _parquet_path_for_year(anio: int) -> Path:
    return BASE_DIR / "data" / "parquet" / f"wells_{anio}.parquet"


def _duckdb_fetchall(sql: str) -> list[Any]:
    """
    Ejecuta SQL en una conexión propia. duckdb.sql() usa un default compartido;
    con peticiones HTTP concurrentes (map + sidebar) el segundo fetchall puede
    invalidar el resultado pendiente del primero (p. ej. en Windows).
    """
    con = duckdb.connect(":memory:")
    try:
        return con.sql(sql).fetchall()
    finally:
        con.close()


def _parquet_total_rows_from_sql(sql: str) -> int | None:
    """
    Tras un SELECT con 0 filas, cuenta registros del Parquet de pozos citado en el SQL
    (sin filtros) para separar 'archivo vacío' de 'filtro demasiado estricto' (p. ej. 2026).
    """
    paths = re.findall(
        r"read_parquet\(\s*'([^']+)'\s*\)",
        sql,
        flags=re.IGNORECASE,
    )
    if not paths:
        return None
    chosen: str | None = None
    for raw in paths:
        low = raw.lower()
        if "wells_" in low and low.endswith(".parquet"):
            chosen = raw
            break
    if chosen is None:
        chosen = paths[0]
    path = Path(chosen)
    if not path.is_absolute():
        path = (BASE_DIR / path).resolve()
    if not path.is_file():
        return None
    posix = path.as_posix().replace("'", "''")
    try:
        count_rows = _duckdb_fetchall(
            f"SELECT count(*) FROM read_parquet('{posix}')",
        )
        if count_rows and count_rows[0] and count_rows[0][0] is not None:
            return int(count_rows[0][0])
    except Exception:
        _chat_log.exception("parquet_total_rows_from_sql path=%r", path)
        return None
    return None


def _sanitize_json_value(value: Any) -> Any:
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    if isinstance(value, dict):
        return {k: _sanitize_json_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_json_value(v) for v in value]
    return value


def _rows_to_dicts(rel: Any) -> list[dict]:
    try:
        df = rel.df()
    except Exception:
        return []
    if df.empty:
        return []
    raw = df.to_json(orient="records", date_format="iso")
    rows = json.loads(raw)
    return [_sanitize_json_value(row) for row in rows]


def _extract_well_siglas(rows: list[dict]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for row in rows:
        raw = row.get("sigla")
        if raw is None:
            continue
        s = str(raw).strip()
        if not s or s in seen:
            continue
        seen.add(s)
        ordered.append(s)
    return ordered


@app.post("/api/chat/query", response_model=ChatQueryResponse)
def chat_query(body: ChatQueryRequest) -> ChatQueryResponse:
    _chat_log.info("chat_query pregunta=%r", body.pregunta)
    agent = get_agent()
    try:
        interpretation = agent.interpret_question(
            body.pregunta,
            anio_context=body.anio,
        )
    except SQLSecurityError as exc:
        _chat_log.warning("sql_security_error pregunta=%r error=%s", body.pregunta, exc)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except json.JSONDecodeError as exc:
        _chat_log.warning("agent_json_parse pregunta=%r error=%s", body.pregunta, exc)
        raise HTTPException(
            status_code=502,
            detail="La IA devolvió un formato inválido. Reintentá la consulta.",
        ) from exc
    except APIError as exc:
        _chat_log.exception("openai_error interpret pregunta=%r", body.pregunta)
        raise HTTPException(
            status_code=502,
            detail="Error al generar la consulta con el servicio de IA.",
        ) from exc
    except AgentResponseError as exc:
        _chat_log.warning("agent_response_error interpret pregunta=%r error=%s", body.pregunta, exc)
        raise HTTPException(
            status_code=502,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        _chat_log.exception("interpret_unexpected pregunta=%r", body.pregunta)
        raise HTTPException(
            status_code=500,
            detail="Error interno al interpretar la pregunta. Revisá la consola de Uvicorn.",
        ) from exc

    if not interpretation.in_domain or not interpretation.sql:
        _chat_log.info("out_of_domain pregunta=%r", body.pregunta)
        return ChatQueryResponse(
            resultado=None,
            sql_generado=None,
            mensaje_ia=OUT_OF_DOMAIN_MESSAGE,
            well_siglas=[],
            empresa_sidebar=None,
            provincia_sidebar=None,
        )

    sql_raw = interpretation.sql
    sql = apply_listing_row_limit(sql_raw)
    if sql != sql_raw:
        _chat_log.info("sql_listing_limit_applied antes=%r despues=%r", sql_raw, sql)

    _chat_log.info("sql_generado=%r", sql)
    try:
        con = duckdb.connect(":memory:")
        try:
            relation = con.sql(sql)
            rows = _rows_to_dicts(relation)
        finally:
            con.close()
    except Exception:
        _chat_log.exception("duckdb_error sql=%r", sql)
        raise HTTPException(
            status_code=500,
            detail="No se pudo ejecutar la consulta generada.",
        ) from None

    parquet_total: int | None = None
    if not rows:
        parquet_total = _parquet_total_rows_from_sql(sql)
        if parquet_total is not None:
            _chat_log.info("chat_query empty rows; parquet count=%s", parquet_total)

    try:
        mensaje_ia = agent.summarize_results(
            body.pregunta,
            sql,
            rows,
            parquet_file_row_count=parquet_total,
        )
    except APIError:
        _chat_log.exception("openai_error summarize sql=%r", sql)
        if not rows:
            y = dataset_year_from_sql(sql)
            mensaje_ia = (
                f"No se encontraron registros para la consulta indicada en la base de datos "
                f"de {y}. Verifique si el nombre de la operadora o provincia es correcto."
            )
        else:
            mensaje_ia = (
                f"Consulta ejecutada ({len(rows)} filas). "
                "No se pudo generar el resumen automático; revisá la tabla de resultados."
            )
    if not mensaje_ia:
        mensaje_ia = f"Consulta ejecutada. Filas devueltas: {len(rows)}."

    return ChatQueryResponse(
        resultado=rows if rows else [],
        sql_generado=sql,
        mensaje_ia=mensaje_ia,
        well_siglas=_extract_well_siglas(rows),
        empresa_sidebar=interpretation.empresa_sidebar,
        provincia_sidebar=interpretation.provincia_sidebar,
    )


@app.get("/")
def root() -> dict[str, Any]:
    """Evita 404 en la raíz y orienta a documentación y chat."""
    return {
        "service": "App PyG V2 API",
        "docs": "/docs",
        "health": "/api/health",
        "chat": "POST /api/chat/query",
        "insights": "GET /api/insights/stats",
        "hint": "La UI en Vite usa el proxy /api hacia este servidor (puerto 8000).",
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/insights/stats", response_model=InsightsStatsResponse)
def insights_stats() -> InsightsStatsResponse:
    """Totales de auditoría LLM y últimas consultas para el panel Insights."""
    raw = get_insights_stats()
    return InsightsStatsResponse(
        total_consultas=int(raw["total_consultas"]),
        total_tokens=int(raw["total_tokens"]),
        gasto_total_usd=float(raw["gasto_total_usd"]),
        ultimas_consultas=[InsightLogRow(**row) for row in raw["ultimas_consultas"]],
    )


@app.get("/api/filter-options", response_model=FilterOptionsResponse)
def filter_options(
    anio: int = Query(2025, ge=2025, le=2026, description="Año del dataset Parquet"),
) -> FilterOptionsResponse:
    """Valores distintos de empresa y provincia para poblar la sidebar (alineado al año activo)."""
    path = _parquet_path_for_year(anio)
    if not path.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"No existe el dataset para el año {anio}: {path.name}",
        )
    posix = path.as_posix().replace("'", "''")
    sql_emp = (
        f"SELECT DISTINCT empresa FROM read_parquet('{posix}') "
        "WHERE empresa IS NOT NULL AND LENGTH(TRIM(CAST(empresa AS VARCHAR))) > 0 "
        "ORDER BY empresa"
    )
    sql_prov = (
        f"SELECT DISTINCT provincia FROM read_parquet('{posix}') "
        "WHERE provincia IS NOT NULL AND LENGTH(TRIM(CAST(provincia AS VARCHAR))) > 0 "
        "ORDER BY provincia"
    )
    try:
        con = duckdb.connect(":memory:")
        try:
            emp_rows = con.sql(sql_emp).fetchall()
            prov_rows = con.sql(sql_prov).fetchall()
        finally:
            con.close()
    except Exception:
        _chat_log.exception("filter_options duckdb anio=%s", anio)
        raise HTTPException(
            status_code=500,
            detail="No se pudieron leer las opciones de filtro desde el Parquet.",
        ) from None
    empresas = [str(r[0]).strip() for r in emp_rows if r and r[0] is not None]
    provincias = [str(r[0]).strip() for r in prov_rows if r and r[0] is not None]
    return FilterOptionsResponse(empresas=empresas, provincias=provincias)


def _sql_in_list_str(values: list[str]) -> str | None:
    parts: list[str] = []
    for raw in values:
        s = str(raw).strip()
        if not s:
            continue
        parts.append("'" + s.replace("'", "''") + "'")
    if not parts:
        return None
    return "(" + ", ".join(parts) + ")"


@app.get("/api/map/points", response_model=list[MapPointRow])
def map_points(
    anio: int = Query(2025, ge=2025, le=2026),
    empresa: list[str] | None = Query(None),
    provincia: list[str] | None = Query(None),
    for_chat: bool = Query(
        False,
        description="True: devuelve todas las siglas con coords (sync chat). False: LIMIT 5000 por prod_pet.",
    ),
) -> list[MapPointRow]:
    """
    Puntos de pozos para Leaflet (opcionalmente filtrados por empresa/provincia como la sidebar).

    Incluye filas del Parquet con lat/long válidos; una fila por sigla (GROUP BY).

    - Modo normal (for_chat=false): hasta 5000 pozos, ordenados por producción de petróleo
      agregada (SUM prod_pet) descendente para priorizar pozos más relevantes.
    - Modo chat (for_chat=true): sin límite ni orden por producción, para sincronizar siglas
      del asistente con cualquier pozo del año.

    La sigla se devuelve tal como en el Parquet (sin strip en Python); el frontend normaliza match.
    """
    path = _parquet_path_for_year(anio)
    if not path.is_file():
        raise HTTPException(
            status_code=404,
            detail=f"No existe el dataset para el año {anio}: {path.name}",
        )
    posix = path.as_posix().replace("'", "''")
    emp_vals = [e for e in (empresa or []) if e and str(e).strip()]
    prov_vals = [p for p in (provincia or []) if p and str(p).strip()]
    emp_in = _sql_in_list_str(emp_vals)
    prov_in = _sql_in_list_str(prov_vals)
    where_extra = ""
    if emp_in:
        where_extra += f" AND empresa IN {emp_in}"
    if prov_in:
        where_extra += f" AND provincia IN {prov_in}"
    base = (
        f"SELECT sigla, any_value(latitud) AS latitud, any_value(longitud) AS longitud "
        f"FROM read_parquet('{posix}') "
        "WHERE latitud IS NOT NULL AND longitud IS NOT NULL "
        "AND sigla IS NOT NULL AND LENGTH(TRIM(CAST(sigla AS VARCHAR))) > 0 "
        f"{where_extra} "
        "GROUP BY sigla "
    )
    if for_chat:
        sql = base
    else:
        sql = (
            base
            + "ORDER BY SUM(COALESCE(CAST(prod_pet AS DOUBLE), 0.0)) DESC "
            + "LIMIT 5000"
        )
    try:
        rows = _duckdb_fetchall(sql)
    except Exception:
        _chat_log.exception("map_points duckdb anio=%s", anio)
        raise HTTPException(
            status_code=500,
            detail="No se pudieron leer los puntos del mapa.",
        ) from None
    out: list[MapPointRow] = []
    for r in rows:
        if not r or len(r) < 3:
            continue
        try:
            raw_sig = r[0]
            if raw_sig is None:
                continue
            out.append(
                MapPointRow(
                    sigla=str(raw_sig),
                    latitud=float(r[1]),
                    longitud=float(r[2]),
                )
            )
        except (TypeError, ValueError):
            continue
    return out
