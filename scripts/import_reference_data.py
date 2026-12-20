"""Import local settings, game history and installed assets without overwriting data."""

from pathlib import Path
from shutil import copy2
import sqlite3
import tempfile


ROOT = Path(__file__).resolve().parents[1]
DRAW_SOURCE = ROOT / "reference" / "ai-draw-guess"
DRAW_TARGET = ROOT / "draw_guess"
DRAW_ENTRIES = (
    ".local/config.json",
    ".local/credentials.json",
    ".local/model-checks.json",
    ".local/api-proxies.json",
    ".local/recordings",
    "public/models",
    "public/fonts/LXGWWenKai-Medium.ttf",
    "public/vendor/live2dcubismcore.min.js",
)


def import_draw_data() -> int:
    copied = 0
    for relative in DRAW_ENTRIES:
        source = DRAW_SOURCE / relative
        if not source.exists():
            continue
        files = [source] if source.is_file() else source.rglob("*")
        for origin in files:
            if not origin.is_file() or origin.is_symlink():
                continue
            destination = DRAW_TARGET / origin.relative_to(DRAW_SOURCE)
            if destination.exists():
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as pending:
                temporary = Path(pending.name)
            try:
                copy2(origin, temporary)
                if destination.exists():
                    continue
                temporary.rename(destination)
            finally:
                temporary.unlink(missing_ok=True)
            copied += 1
    return copied


def import_board_database() -> bool:
    source = ROOT / "reference" / "cedarduet" / "data" / "local-duel.db"
    destination = ROOT / "data" / "local-duel.db"
    if not source.exists() or destination.exists():
        return False
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as pending:
        temporary = Path(pending.name)
    try:
        old = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
        new = sqlite3.connect(temporary)
        try:
            old.backup(new)
        finally:
            new.close()
            old.close()
        if destination.exists():
            return False
        temporary.rename(destination)
    finally:
        temporary.unlink(missing_ok=True)
    return True


if __name__ == "__main__":
    print(f"Imported {import_draw_data()} local AI and asset files.")
    print(f"Imported existing game database: {import_board_database()}")
