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


def upgrade_database_schema(db_path: Path | None = None) -> Path:
    """Idempotently run SQLite schema migrations on the target local database."""
    import os
    import sys

    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from app import database

    target = db_path or (ROOT / "data" / "local-duel.db")
    previous = database.DB_PATH
    try:
        database.DB_PATH = target
        database.init_db()
    finally:
        database.DB_PATH = previous
    return target


def migrate_all() -> dict[str, object]:
    """Run all idempotent reference imports and SQLite schema upgrades."""
    copied_draw = import_draw_data()
    copied_db = import_board_database()
    upgraded_db = upgrade_database_schema()
    return {
        "copied_draw_files": copied_draw,
        "copied_board_db": copied_db,
        "upgraded_db": str(upgraded_db),
    }


if __name__ == "__main__":
    summary = migrate_all()
    print(f"Imported {summary['copied_draw_files']} local AI and asset files.")
    print(f"Imported existing game database: {summary['copied_board_db']}")
    print(f"Upgraded SQLite schema: {summary['upgraded_db']}")
