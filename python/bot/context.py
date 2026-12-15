# python/bot/context.py
from dataclasses import dataclass
from typing import Optional


@dataclass
class ActionContext:
    """Mutable state shared between an action and the runner's cleanup logic."""
    out_file: Optional[str] = None
