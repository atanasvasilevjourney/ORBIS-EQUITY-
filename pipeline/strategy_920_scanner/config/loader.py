from __future__ import annotations

from pathlib import Path

import yaml

_CFG = Path(__file__).resolve().parent / "strategy_920_scanner.yaml"


def load_config() -> dict:
    with _CFG.open() as f:
        return yaml.safe_load(f)