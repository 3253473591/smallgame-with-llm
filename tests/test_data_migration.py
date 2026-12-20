"""Tests for P1-04: idempotent reference data migration and SQLite schema upgrade."""

from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import import_reference_data


class DataMigrationTests(unittest.TestCase):
    def test_migration_is_idempotent_and_upgrades_legacy_sqlite_schema(self):
        with tempfile.TemporaryDirectory(prefix="p1-04-mig-") as tmp:
            root = Path(tmp)
            draw_src = root / "reference" / "ai-draw-guess"
            draw_dst = root / "draw_guess"
            (draw_src / ".local").mkdir(parents=True)
            (draw_src / ".local" / "config.json").write_text('{"players":[]}', encoding="utf-8")
            (draw_src / ".local" / "recordings").mkdir(parents=True)
            (draw_src / ".local" / "recordings" / "rec1.jsonl").write_text('{"v":1}\n', encoding="utf-8")

            legacy_db = root / "reference" / "cedarduet" / "data" / "local-duel.db"
            legacy_db.parent.mkdir(parents=True)
            conn = sqlite3.connect(legacy_db)
            conn.execute(
                """
                CREATE TABLE rooms (
                    room_id TEXT PRIMARY KEY,
                    game_type TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    board_state TEXT NOT NULL,
                    turn TEXT NOT NULL,
                    current_player_id TEXT,
                    revision INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    winner TEXT,
                    winner_player_id TEXT,
                    result_json TEXT,
                    stake INTEGER NOT NULL DEFAULT 0,
                    initiator_player_id TEXT,
                    confirmation_required INTEGER NOT NULL DEFAULT 0,
                    confirmation_expires_at TEXT,
                    preserved INTEGER NOT NULL DEFAULT 0,
                    terminal_at TEXT,
                    terminal_reason TEXT,
                    rematch_of_room_id TEXT,
                    rematch_root_room_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    last_move_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE room_participants (
                    room_id TEXT NOT NULL,
                    player_id TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    participant_kind TEXT NOT NULL DEFAULT 'bound_machine',
                    npc_persona_id TEXT,
                    seat_index INTEGER NOT NULL,
                    token TEXT,
                    join_status TEXT NOT NULL DEFAULT 'joined',
                    activity_state TEXT NOT NULL DEFAULT 'active',
                    active INTEGER NOT NULL DEFAULT 1,
                    joined_at TEXT NOT NULL,
                    PRIMARY KEY (room_id, player_id)
                )
                """
            )
            conn.commit()
            conn.close()

            with patch.object(import_reference_data, "ROOT", root), \
                 patch.object(import_reference_data, "DRAW_SOURCE", draw_src), \
                 patch.object(import_reference_data, "DRAW_TARGET", draw_dst):
                first = import_reference_data.migrate_all()
                self.assertEqual(first["copied_draw_files"], 2)
                self.assertTrue(first["copied_board_db"])

                # User modifies target config -> second migration must NOT overwrite it.
                (draw_dst / ".local" / "config.json").write_text('{"players":["custom"]}', encoding="utf-8")
                second = import_reference_data.migrate_all()
                self.assertEqual(second["copied_draw_files"], 0)
                self.assertFalse(second["copied_board_db"])
                self.assertEqual(
                    (draw_dst / ".local" / "config.json").read_text(encoding="utf-8"),
                    '{"players":["custom"]}',
                )

                # Upgraded SQLite DB must contain P1-01 columns and P1-02 tables.
                upgraded = sqlite3.connect(root / "data" / "local-duel.db")
                try:
                    cols = {row[1] for row in upgraded.execute("PRAGMA table_info(rooms)")}
                    self.assertIn("match_mode", cols)
                    self.assertIn("difficulty", cols)
                    tables = {
                        row[0]
                        for row in upgraded.execute(
                            "SELECT name FROM sqlite_master WHERE type='table'"
                        )
                    }
                    self.assertIn("room_snapshots", tables)
                    self.assertIn("room_reviews", tables)
                finally:
                    upgraded.close()


if __name__ == "__main__":
    unittest.main()
