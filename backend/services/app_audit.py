"""
Auditoría de llamadas a OpenAI: tabla DuckDB app_logs y agregados para /api/insights.
"""
from __future__ import annotations

import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb

from backend.config import ROOT_DIR

AUDIT_DB_PATH = ROOT_DIR / "data" / "duckdb" / "app_audit.duckdb"

# V2: tarifa de referencia USD por 1.000 tokens totales (prompt + completion).
# Alinear con el modelo de costos acordado para el proyecto (p. ej. 0,015 USD / 1k).
USD_PER_1K_TOKENS = 0.015

_audit_lock = threading.Lock()


def _ensure_parent_dir() -> None:
    AUDIT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)


def _ensure_schema(con: duckdb.DuckDBPyConnection) -> None:
    con.execute(
        """
        CREATE TABLE IF NOT EXISTS app_logs (
            id BIGINT PRIMARY KEY,
            fecha TIMESTAMP NOT NULL,
            pregunta VARCHAR NOT NULL,
            tokens_prompt INTEGER NOT NULL,
            tokens_completion INTEGER NOT NULL,
            costo_estimado DOUBLE NOT NULL
        );
        """
    )


def _next_id(con: duckdb.DuckDBPyConnection) -> int:
    row = con.execute("SELECT COALESCE(MAX(id), 0) FROM app_logs").fetchone()
    base = row[0] if row and row[0] is not None else 0
    return int(base) + 1


def log_llm_call(pregunta: str, completion_usage: Any) -> None:
    """Registra una respuesta exitosa de OpenAI (usage del objeto completion)."""
    if completion_usage is None:
        return
    pt = int(getattr(completion_usage, "prompt_tokens", None) or 0)
    ct = int(getattr(completion_usage, "completion_tokens", None) or 0)
    total = pt + ct
    cost = (total / 1000.0) * USD_PER_1K_TOKENS
    text = (pregunta or "").strip()
    if len(text) > 4000:
        text = text[:3997] + "..."
    _ensure_parent_dir()
    with _audit_lock:
        con = duckdb.connect(str(AUDIT_DB_PATH))
        try:
            _ensure_schema(con)
            nid = _next_id(con)
            con.execute(
                """
                INSERT INTO app_logs (id, fecha, pregunta, tokens_prompt, tokens_completion, costo_estimado)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                [nid, datetime.now(timezone.utc), text, pt, ct, float(cost)],
            )
        finally:
            con.close()


def get_insights_stats() -> dict[str, Any]:
    """Totales y últimas filas para el panel de monitoreo."""
    if not AUDIT_DB_PATH.is_file():
        return {
            "total_consultas": 0,
            "total_tokens": 0,
            "gasto_total_usd": 0.0,
            "ultimas_consultas": [],
        }
    con = duckdb.connect(str(AUDIT_DB_PATH), read_only=True)
    try:
        row = con.execute(
            """
            SELECT
                COUNT(*),
                COALESCE(SUM(tokens_prompt + tokens_completion), 0),
                COALESCE(SUM(costo_estimado), 0.0)
            FROM app_logs
            """
        ).fetchone()
        total_q = int(row[0] or 0) if row else 0
        total_tok = int(row[1] or 0) if row else 0
        total_usd = float(row[2] or 0.0) if row else 0.0
        recent_rows = con.execute(
            """
            SELECT fecha, pregunta, tokens_prompt, tokens_completion, costo_estimado
            FROM app_logs
            ORDER BY id DESC
            LIMIT 5
            """
        ).fetchall()
    finally:
        con.close()

    ultimas: list[dict[str, Any]] = []
    for r in recent_rows:
        if not r or len(r) < 5:
            continue
        fecha = r[0]
        ultimas.append(
            {
                "fecha": fecha.isoformat() if hasattr(fecha, "isoformat") else str(fecha),
                "pregunta": str(r[1]) if r[1] is not None else "",
                "tokens_prompt": int(r[2] or 0),
                "tokens_completion": int(r[3] or 0),
                "costo_estimado_usd": round(float(r[4] or 0.0), 6),
            }
        )

    return {
        "total_consultas": total_q,
        "total_tokens": total_tok,
        "gasto_total_usd": round(total_usd, 6),
        "ultimas_consultas": ultimas,
    }
