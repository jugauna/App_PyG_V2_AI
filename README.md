# PyG Intelligence v2.0 — Dashboard de Análisis de Hidrocarburos

Aplicación full-stack para explorar producción y ubicación de pozos (Neuquina y cuencas asociadas) con mapa interactivo, filtros por operadora y provincia, y un asistente en lenguaje natural que traduce preguntas a SQL sobre datos históricos.

## Stack técnico

| Capa | Tecnologías |
|------|-------------|
| **Frontend** | React, Vite, Leaflet (react-leaflet), Radix UI (donde aplica en la UI), TypeScript |
| **Backend** | FastAPI, DuckDB, integración OpenAI (agente SQL + resumen) |

Los datos analíticos se sirven desde archivos **Apache Parquet** consultados en tiempo real con DuckDB; la auditoría de uso del modelo se persiste en una base **DuckDB** local (`app_audit.duckdb`).

## Arquitectura de datos

- Los datasets anuales viven en `data/parquet/` (`wells_2025.parquet`, `wells_2026.parquet`).
- El backend lee Parquet con `read_parquet(...)` para mantener **alto rendimiento** incluso con **más de 5.000 pozos** en el universo del año.
- En el mapa, el modo estándar prioriza hasta **5.000** puntos por producción de petróleo; cuando el chat devuelve **siglas concretas**, se solicita el conjunto completo del año (`for_chat=true`) para sincronizar mapa y respuesta sin perder pozos.

El esquema detallado de columnas y reglas de negocio está en [`docs/DB_SCHEMA.md`](docs/DB_SCHEMA.md).

## Guía de instalación

### Requisitos

- Python 3.11+ (recomendado)
- Node.js 20+ y npm

### Backend (FastAPI)

```bash
cd ruta/al/repo
python -m venv .venv
```

**Windows (PowerShell):** `.\.venv\Scripts\Activate.ps1`  
**macOS/Linux:** `source .venv/bin/activate`

```bash
pip install -r requirements.txt
# PowerShell: Copy-Item .env.example .env   |   cmd: copy .env.example .env
# Editá .env en la raíz y completá OPENAI_API_KEY
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

La documentación interactiva de la API: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### Frontend (Vite)

En otra terminal:

```bash
cd frontend
npm install
npm run dev
```

La UI suele quedar en [http://127.0.0.1:5173](http://127.0.0.1:5173); Vite proxifica `/api` hacia el backend en el puerto 8000.

Si servís el build estático **sin** proxy, copiá `frontend/.env.example` a `frontend/.env` y definí `VITE_API_ORIGIN=http://127.0.0.1:8000` (u otra URL del API).

### Script opcional (Windows)

`run-app.ps1` valida la presencia de `OPENAI_API_KEY` antes de levantar servicios.

## Auditoría y costos

- **Logs estructurados**: el backend configura logging de aplicación y de flujo de chat (ver `backend/logging_setup.py`).
- **Insights de costos**: cada llamada exitosa a OpenAI registrada en `app_logs` incluye tokens de prompt y completion y un **costo estimado en USD** coherente con el modelo de referencia V2 (**USD 0,015 por 1.000 tokens totales**). Los totales y el historial reciente se exponen en `GET /api/insights/stats` y en el panel **Insights** de la barra superior.

## Documentación para el equipo

- [Manual de usuario](docs/MANUAL_USUARIO.md) — uso del dashboard (filtros, chat, mapa, Insights).
- [Manual técnico](docs/MANUAL_TECNICO.md) — API, Parquet, normalización SQL y sincronización mapa–chat.

## Licencia y datos

Los archivos Parquet y claves API no se versionan. Usá `.env` local y datasets bajo `data/` según las políticas de tu organización.
