# Manual técnico — PyG Intelligence v2.0

Referencia para desarrollo, integración y operación del backend FastAPI y del frontend Vite.

## 1. API REST (`main.py`)

Base URL típica en desarrollo: `http://127.0.0.1:8000`. CORS permite orígenes Vite (`5173`, `4173`).

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET` | `/` | Metadatos del servicio y enlaces a docs y rutas clave. |
| `GET` | `/api/health` | `{"status": "ok"}` — comprobación viva. |
| `POST` | `/api/chat/query` | Cuerpo JSON: `pregunta` (string), `anio` (opcional, 2025–2026). Respuesta: `resultado`, `sql_generado`, `mensaje_ia`, `well_siglas`, `empresa_sidebar`, `provincia_sidebar`. |
| `GET` | `/api/filter-options?anio=` | Listas ordenadas `empresas` y `provincias` desde el Parquet del año. |
| `GET` | `/api/map/points?anio=&empresa=&provincia=&for_chat=` | Puntos `sigla`, `latitud`, `longitud`. `for_chat=false` (default): hasta 5000 pozos ordenados por suma de `prod_pet`. `for_chat=true`: todos los pozos con coordenadas del año (sin límite ni ese orden), para alinear con siglas del chat. |
| `GET` | `/api/insights/stats` | Totales de auditoría LLM y últimas filas de `app_logs`. |

Errores habituales: `503` si falta `OPENAI_API_KEY`; `404` si no existe el Parquet del año; `400` en violaciones de seguridad SQL; `502` en fallos del proveedor o JSON inválido del modelo.

OpenAPI: `/docs` (Swagger UI).

## 2. Estructura de los archivos `.parquet`

Ubicación: `data/parquet/wells_<año>.parquet` (p. ej. `wells_2025.parquet`).

Los archivos comparten el mismo conjunto de columnas y tipos. Resumen (detalle en [DB_SCHEMA.md](DB_SCHEMA.md)):

| Columna | Uso típico |
|---------|------------|
| `sigla` | Identificador principal de pozo en UI y chat. |
| `anio`, `mes` | Tiempo; `mes` 1–12. |
| `idpozo` | Identificador numérico interno. |
| `empresa`, `yacimiento`, `provincia`, `cuenca` | Dimensiones geográficas y operadoras. |
| `latitud`, `longitud` | Mapa Leaflet. |
| `prod_pet`, `prod_gas`, `prod_agua` | Producción (unidades en DB_SCHEMA). |
| `tipoestado`, `tipoextraccion`, `tipo_de_recurso` | Clasificación operativa. |
| `profundidad_medida`, fechas de perforación | Atributos de pozo. |

## 3. Normalización de texto y “siglas” en SQL

### En el agente (backend)

El servicio `AIAgentService` (`backend/services/ai_agent.py`) inyecta al modelo reglas obligatorias DuckDB, alineadas con [DB_SCHEMA.md](DB_SCHEMA.md):

- Solo `SELECT` (una sentencia), sin DML/DDL.
- Filtros `VARCHAR`: **UPPER** + **LIKE** con comodines.
- **Insensibilidad a acentos**: misma expresión `TRANSLATE(UPPER(COALESCE(col, '')), '<mapa acentos>', '<mapa sin acento>')` sobre columna y literal.
- Heurísticas para **cuenca/provincia** (quitar prefijos tipo “Cuenca ”, “Provincia de ”, etc.).
- **Sigla**: filtrar con la misma familia de funciones; priorizar `sigla` sobre `idpozo` en resultados.
- Listados sin límite explícito: el backend puede aplicar `LIMIT 20` vía `apply_listing_row_limit` en `main.py` para proteger la UI.

### En el mapa (frontend)

Las siglas que vienen del API en JSON y las del endpoint de puntos se comparan con:

- **Normalización visual/mapa**: `String(s).toUpperCase().trim()` en ambos lados de la igualdad (`eqSiglaChat` en `WellsMap.tsx`).

El backend **no** recorta la sigla en Python al armar `MapPointRow`; la coincidencia flexible ocurre en el cliente.

## 4. `MapChatViewSync`

Componente en `frontend/src/components/WellsMap.tsx` (subcomponente memorizado).

**Responsabilidad**: cuando el contexto tiene `chatWellSiglas` y existen `displayPoints` filtrados para esas siglas, ajusta la vista del mapa con `fitBounds`:

1. Construye una clave estable ordenando siglas normalizadas y las coordenadas de los puntos mostrados (evita re-zoom innecesario si nada cambió).
2. Si hay un solo punto, expande artificialmente el bounds para que el zoom no sea degenerado.
3. Usa `maxZoom: 15` y padding fijo para encuadrar los pozos del chat.

**Datos de entrada**: `chatSiglas` desde `WellsContext` y `points` ya filtrados (intersección siglas ↔ dataset cargado). No renderiza UI; solo efectos sobre la instancia Leaflet vía `useMap()`.

## 5. Auditoría y costos

- Implementación: `backend/services/app_audit.py`.
- Persistencia: `data/duckdb/app_audit.duckdb`, tabla `app_logs`.
- Tras cada completion exitosa, `log_llm_call` guarda tokens y costo estimado: **USD 0,015 por 1.000 tokens totales** (prompt + completion), constante `USD_PER_1K_TOKENS`.

## 6. Variables de entorno

Ver `.env.example` en la raíz del repositorio (`OPENAI_API_KEY`, opcional `VITE_API_ORIGIN` para el frontend).

## 7. Referencias de código

- Entrada HTTP y rutas: `main.py`.
- Agente y prompts: `backend/services/ai_agent.py`.
- Logging: `backend/logging_setup.py`.
- Cliente mapa y sync: `frontend/src/components/WellsMap.tsx`.
- Estado global (filtros, chat, panel): `frontend/src/context/WellsContext.tsx`.
