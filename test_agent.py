from __future__ import annotations

from pathlib import Path

import duckdb
from dotenv import load_dotenv

from backend.services.ai_agent import AIAgentService, DATASET_PATH, get_hello_world_question

load_dotenv(Path(__file__).resolve().parent / ".env")


def run_hello_world_test() -> None:
    question = get_hello_world_question()
    agent = AIAgentService()
    interpretation = agent.interpret_question(question)
    if not interpretation.in_domain or not interpretation.sql:
        print("Fuera de dominio o sin SQL:", interpretation)
        return
    sql = interpretation.sql

    print("Pregunta:", question)
    print("SQL generado:", sql)

    result = duckdb.sql(sql).fetchall()
    print("Resultado final:", result)


if __name__ == "__main__":
    if not DATASET_PATH.exists():
        raise FileNotFoundError(f"Dataset not found: {DATASET_PATH}")
    run_hello_world_test()
