# Project Manifest V2.0

## Estado

El motor de consulta conversacional esta operativo y la **UI conversacional compacta** esta integrada sobre la vista de mapa (placeholder), enlazada al endpoint de produccion `POST /api/chat/query`.

## Alcance implementado

- Repositorio inicializado con Git local.
- Entorno virtual `.venv` con dependencias declaradas en `requirements.txt`:
  - `openai`, `duckdb`, `fastapi`, `uvicorn`, `pandas`, `pyarrow`, `python-dotenv`
- Variables de entorno: carga de `OPENAI_API_KEY` desde `.env` (plantilla: `.env.example`).
- Servicio AI en `backend/services/ai_agent.py`:
  - Clasificacion de dominio (PyG + esquema de `docs/DB_SCHEMA.md`).
  - Respuesta fija fuera de dominio: *"Lo siento, solo puedo responder consultas técnicas sobre la base de datos de pozos"*.
  - Generacion de SQL solo `SELECT` con validacion de seguridad.
  - Resumen breve (`mensaje_ia`) a partir de los datos devueltos.
- API FastAPI en `main.py`:
  - `POST /api/chat/query` devuelve `resultado`, `sql_generado`, `mensaje_ia`.
  - Logging bajo el logger `app_pyg.chat` (pregunta y SQL generado).
- Frontend React (Vite) en `frontend/`:
  - **ChatKit JS** (script CDN en `index.html`) y paquete `@openai/chatkit-react` instalado para el web component / hooks cuando se use backend ChatKit.
  - `src/components/ChatInterface.tsx`: barra de consulta compacta sobre el mapa; tablas o tarjetas segun el volumen de columnas/filas.
- Prueba CLI: `test_agent.py`.

## Fuentes de verdad

- Esquema oficial: `docs/DB_SCHEMA.md`.
- Datos operativos: `data/parquet/wells_2025.parquet` y `data/parquet/wells_2026.parquet`.

## Garantias de seguridad del agente

- Solo se permite una sentencia SQL `SELECT`.
- Se bloquean sentencias de modificacion de datos o DDL (`DROP`, `DELETE`, `UPDATE`, etc.).
- Se rechazan multiples sentencias en una misma respuesta.

## Como ejecutar

Backend (desde la raiz del repo, con `.env` configurado):

```powershell
.\.venv\Scripts\uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd frontend
npm run dev
```

Prueba del agente (CLI):

```powershell
.\.venv\Scripts\python test_agent.py
```
