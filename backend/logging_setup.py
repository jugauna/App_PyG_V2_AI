from __future__ import annotations

import logging
import sys

APP_LOGGER_NAME = "app_pyg"


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger(APP_LOGGER_NAME)
    if logger.handlers:
        logger.setLevel(level)
        return logger

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter("%(asctime)s | %(levelname)s | %(name)s | %(message)s")
    )
    logger.addHandler(handler)
    logger.setLevel(level)
    return logger


def get_chat_logger() -> logging.Logger:
    return logging.getLogger(f"{APP_LOGGER_NAME}.chat")
