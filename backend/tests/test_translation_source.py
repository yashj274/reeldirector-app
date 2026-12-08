import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def frontend_english_keys():
    source = (ROOT / "frontend" / "src" / "i18n.ts").read_text(encoding="utf-8")
    start = source.index("en: {")
    block = source[start:source.index("\n  },", start)]
    return set(re.findall(r"\b([a-z][a-z0-9_]*): '", block))


def backend_translation_keys():
    source = (ROOT / "backend" / "server.py").read_text(encoding="utf-8")
    start = source.index("UI_TRANSLATION_SOURCE = {")
    end = source.index("\n}\n", start) + 2
    return set(ast.literal_eval(source[start + len("UI_TRANSLATION_SOURCE = "):end]))


def test_every_app_label_can_be_translated():
    missing = sorted(frontend_english_keys() - backend_translation_keys())
    assert not missing, f"Add these labels to UI_TRANSLATION_SOURCE in server.py: {missing}"
