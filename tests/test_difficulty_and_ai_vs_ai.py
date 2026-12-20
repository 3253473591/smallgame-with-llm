"""Tests for P1-01: 4-tier difficulty matrix, 35-game NPC support, and AI-vs-AI play."""

from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from app import database, framework, main
from app.difficulty import (
    difficulty_catalog,
    normalize_match_mode_and_difficulty,
)
from app.games import GAMES
from app.npc_controller import run_current_npc_turn
from app.npc_limits import (
    AI_VS_AI_MAX_UNATTENDED_TURNS,
    is_ai_vs_ai_room,
    unattended_turn_limit,
)
from app.npc_personas import NpcPersona
from app.npc_providers import NpcProvider, ProviderDecision
from app.npc_scheduler import NpcTurnScheduler, npc_visible_action_pacing


_saved_local_env = {
    name: os.environ.get(name)
    for name in ("DUEL_DB_PATH", "DUEL_NPC_PERSONAS_DIR")
}
from app.local_gateway import app as local_app
for _name, _value in _saved_local_env.items():
    if _value is None:
        os.environ.pop(_name, None)
    else:
        os.environ[_name] = _value


class DeterministicFirstActionProvider(NpcProvider):
    name = "test_deterministic"
    available = True
    max_concurrency = 4

    def __init__(self) -> None:
        self.seen_difficulties: list[str] = []
        self.seen_match_modes: list[str] = []

    async def decide(self, request):
        self.seen_difficulties.append(request.difficulty)
        self.seen_match_modes.append(request.match_mode)
        return ProviderDecision(request.legal_actions[0]["action_id"], None)

    async def speak(self, request):
        del request
        return None


class DifficultyAndAiVsAiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="duel-p1-01-")
        self.addCleanup(self.tmp.cleanup)
        self.db_patch = patch.object(
            database, "DB_PATH", Path(self.tmp.name) / "test.db"
        )
        self.db_patch.start()
        self.addCleanup(self.db_patch.stop)
        database.init_db()
        self.personas_patch = patch.object(
            main,
            "select_personas",
            side_effect=lambda count: [
                NpcPersona(f"ai-{i}", f"AI选手{i + 1}", "calm")
                for i in range(count)
            ],
        )
        self.personas_patch.start()
        self.addCleanup(self.personas_patch.stop)
        self.get_persona_patch = patch(
            "app.npc_controller.get_persona",
            side_effect=lambda pid: NpcPersona(pid, f"AI选手{pid}", "calm"),
        )
        self.get_persona_patch.start()
        self.addCleanup(self.get_persona_patch.stop)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(
                app=local_app, client=("127.0.0.1", 45679)
            ),
            base_url="http://127.0.0.1",
        )
        self.addAsyncCleanup(self.client.aclose)

    def test_difficulty_matrix_validation(self):
        self.assertEqual(
            normalize_match_mode_and_difficulty("human_ai", None),
            ("human_ai", "casual"),
        )
        for level in ("casual", "advanced", "expert", "extreme"):
            self.assertEqual(
                normalize_match_mode_and_difficulty("human_ai", level),
                ("human_ai", level),
            )
        self.assertEqual(
            normalize_match_mode_and_difficulty("ai_vs_ai", None),
            ("ai_vs_ai", "expert"),
        )
        for level in ("expert", "extreme"):
            self.assertEqual(
                normalize_match_mode_and_difficulty("ai_vs_ai", level),
                ("ai_vs_ai", level),
            )
        for forbidden in ("casual", "advanced"):
            with self.assertRaises(ValueError):
                normalize_match_mode_and_difficulty("ai_vs_ai", forbidden)
        catalog = difficulty_catalog()
        self.assertEqual([l["id"] for l in catalog["levels"]], ["casual", "advanced", "expert", "extreme"])
        self.assertEqual(catalog["modes"]["human_ai"]["default"], "casual")
        self.assertEqual(catalog["modes"]["ai_vs_ai"]["default"], "expert")
        self.assertEqual(catalog["modes"]["ai_vs_ai"]["disabled"], ["casual", "advanced"])

    def test_all_35_games_support_npcs_and_initial_legal_actions(self):
        self.assertEqual(len(GAMES), 35)
        for game_type, plugin in GAMES.items():
            with self.subTest(game_type=game_type):
                database.DB_PATH = Path(self.tmp.name) / f"{game_type}.db"
                database.init_db()
                self.assertTrue(plugin.supports_npcs, f"{game_type} must support NPCs")
                count = min(plugin.resolved_allowed_player_counts())
                participants = [
                    {
                        "player_id": f"npc:ai-{i}",
                        "display_name": f"AI{i + 1}",
                        "role": "ai",
                        "participant_kind": "system_npc",
                        "npc_persona_id": f"ai-{i}",
                        "seat_index": i,
                        "active": True,
                        "join_status": "joined",
                        "activity_state": "active",
                    }
                    for i in range(count)
                ]
                room = framework.create_room(
                    game_type,
                    "ai_first",
                    "human",
                    "local-human",
                    ordered_participants=participants,
                    enforce_trusted_pair=True,
                    match_mode="ai_vs_ai",
                    difficulty="expert",
                )
                actor = next(
                    p for p in room["participants"]
                    if p["player_id"] == room["current_player_id"]
                )
                actions = plugin.npc_legal_actions(
                    room["board_state"], actor, room["participants"]
                )
                self.assertIsInstance(actions, list)
                self.assertTrue(len(actions) >= 1, f"{game_type} returned empty legal actions")

    async def test_http_difficulty_matrix_and_persistence(self):
        catalog_resp = await self.client.get("/api/games/catalog")
        self.assertEqual(catalog_resp.status_code, 200)
        diff_meta = catalog_resp.json()["difficulty"]
        self.assertEqual(diff_meta["modes"]["human_ai"]["default"], "casual")
        self.assertEqual(diff_meta["modes"]["ai_vs_ai"]["disabled"], ["casual", "advanced"])

        # Server must reject casual and advanced in ai_vs_ai mode.
        for bad_diff in ("casual", "advanced"):
            resp = await self.client.post(
                "/api/rooms",
                json={
                    "game_type": "tictactoe",
                    "match_mode": "ai_vs_ai",
                    "difficulty": bad_diff,
                    "mode": "random",
                },
            )
            self.assertEqual(resp.status_code, 400, resp.text)

        # Create human_ai with default difficulty -> casual.
        human_default = await self.client.post(
            "/api/rooms",
            json={
                "game_type": "tictactoe",
                "match_mode": "human_ai",
                "mode": "human_first",
                "ai_players": [],
                "fill_with_npcs": True,
            },
        )
        self.assertEqual(human_default.status_code, 200, human_default.text)
        room = human_default.json()["room"]
        self.assertEqual(room["match_mode"], "human_ai")
        self.assertEqual(room["difficulty"], "casual")
        self.assertEqual(room["difficulty_label"], "休闲")

        # Refresh preserves mode & difficulty.
        refreshed = await self.client.get(f"/api/rooms/{room['room_id']}")
        self.assertEqual(refreshed.status_code, 200)
        self.assertEqual(refreshed.json()["room"]["match_mode"], "human_ai")
        self.assertEqual(refreshed.json()["room"]["difficulty"], "casual")

        # Create ai_vs_ai with default difficulty -> expert, and verify spectator access.
        ai_default = await self.client.post(
            "/api/rooms",
            json={
                "game_type": "tictactoe",
                "match_mode": "ai_vs_ai",
                "mode": "random",
            },
        )
        self.assertEqual(ai_default.status_code, 200, ai_default.text)
        ai_room = ai_default.json()["room"]
        self.assertEqual(ai_room["match_mode"], "ai_vs_ai")
        self.assertEqual(ai_room["difficulty"], "expert")
        self.assertEqual(ai_room["difficulty_label"], "专家")
        self.assertTrue(ai_room["spectating"])
        self.assertEqual(len(ai_room["spectator_choices"]), 2)

        ai_refreshed = await self.client.get(f"/api/rooms/{ai_room['room_id']}")
        self.assertEqual(ai_refreshed.status_code, 200)
        self.assertEqual(ai_refreshed.json()["room"]["match_mode"], "ai_vs_ai")
        self.assertEqual(ai_refreshed.json()["room"]["difficulty"], "expert")

    async def test_ai_vs_ai_unattended_limit_and_pacing(self):
        ai_room = {
            "game_type": "tictactoe",
            "match_mode": "ai_vs_ai",
            "difficulty": "extreme",
            "participants": [
                {"participant_kind": "system_npc", "join_status": "joined", "active": True, "activity_state": "active"},
                {"participant_kind": "system_npc", "join_status": "joined", "active": True, "activity_state": "active"},
            ],
        }
        self.assertTrue(is_ai_vs_ai_room(ai_room))
        self.assertEqual(unattended_turn_limit(ai_room), AI_VS_AI_MAX_UNATTENDED_TURNS)
        pacing = npc_visible_action_pacing(ai_room)
        self.assertLess(pacing.scheduler_delay_seconds, 1.0)

    async def test_complete_ai_vs_ai_games_across_categories(self):
        # Test full completion via NpcTurnScheduler (no premature 2-round stop!)
        # across board, card, tabletop, and dice (with deterministic mock provider).
        local_games = [
            ("tictactoe", "extreme"),
            ("connect4", "expert"),
            ("othello", "expert"),
            ("bomb_plane", "expert"),
            ("texas_holdem", "expert"),
        ]
        for game_type, difficulty in local_games:
            with self.subTest(game_type=game_type, difficulty=difficulty):
                resp = await self.client.post(
                    "/api/rooms",
                    json={
                        "game_type": game_type,
                        "match_mode": "ai_vs_ai",
                        "difficulty": difficulty,
                        "mode": "random",
                    },
                )
                self.assertEqual(resp.status_code, 200, resp.text)
                room_id = resp.json()["room"]["room_id"]

                async def no_sleep(_seconds: float) -> None:
                    return None

                scheduler = NpcTurnScheduler(
                    visible_action_delay_seconds=0.0,
                    action_sleeper=no_sleep,
                )
                await scheduler.start()
                try:
                    await scheduler.schedule(room_id)
                    for _ in range(300):
                        current = framework.get_room(room_id, read_only=True)
                        if current["status"] == "finished":
                            break
                        await asyncio.sleep(0.01)
                    final = framework.get_room(room_id, read_only=True)
                    self.assertEqual(
                        final["status"],
                        "finished",
                        f"{game_type} did not finish (rev={final['revision']})",
                    )
                    self.assertNotEqual(final.get("terminal_reason"), "only_system_npcs_remaining")
                    self.assertNotEqual((final.get("result") or {}).get("reason"), "only_system_npcs_remaining")
                    self.assertGreaterEqual(final["revision"], 5)
                    self.assertEqual(final["match_mode"], "ai_vs_ai")
                    self.assertEqual(final["difficulty"], difficulty)
                finally:
                    await scheduler.shutdown()

        # Also test a provider-driven dice game (yahtzee) in ai_vs_ai mode.
        provider = DeterministicFirstActionProvider()
        with patch.object(
            main,
            "npc_provider_capabilities",
            return_value={"available": True, "provider": "test", "reason": None},
        ), patch("app.local_gateway.npc_provider_capabilities", return_value={"available": True}):
            resp = await self.client.post(
                "/api/rooms",
                json={
                    "game_type": "yahtzee",
                    "match_mode": "ai_vs_ai",
                    "difficulty": "extreme",
                    "target_player_count": 2,
                    "mode": "random",
                },
            )
            self.assertEqual(resp.status_code, 200, resp.text)
            yahtzee_id = resp.json()["room"]["room_id"]

        for _ in range(200):
            cur = framework.get_room(yahtzee_id, read_only=True)
            if cur["status"] == "finished":
                break
            await run_current_npc_turn(yahtzee_id, provider=provider)
        final_yahtzee = framework.get_room(yahtzee_id, read_only=True)
        self.assertEqual(final_yahtzee["status"], "finished")
        self.assertNotEqual(final_yahtzee.get("terminal_reason"), "only_system_npcs_remaining")
        self.assertIn("extreme", provider.seen_difficulties)
        self.assertIn("ai_vs_ai", provider.seen_match_modes)

    async def test_human_ai_direct_npc_play_across_difficulties(self):
        for difficulty in ("casual", "advanced", "expert", "extreme"):
            with self.subTest(difficulty=difficulty):
                resp = await self.client.post(
                    "/api/rooms",
                    json={
                        "game_type": "tictactoe",
                        "match_mode": "human_ai",
                        "difficulty": difficulty,
                        "mode": "human_first",
                        "ai_players": [],
                        "fill_with_npcs": True,
                    },
                )
                self.assertEqual(resp.status_code, 200, resp.text)
                room = resp.json()["room"]
                self.assertEqual(room["difficulty"], difficulty)
                move_resp = await self.client.post(
                    f"/api/rooms/{room['room_id']}/move",
                    json={"move": {"row": 1, "col": 1}, "revision": room["revision"]},
                )
                self.assertEqual(move_resp.status_code, 200, move_resp.text)
                # Run the NPC reply turn.
                turn_result = await run_current_npc_turn(room["room_id"])
                self.assertEqual(turn_result.status, "applied")
                self.assertEqual(turn_result.source, "local")
                updated = framework.get_room(room["room_id"], read_only=True)
                self.assertEqual(updated["revision"], 2)
                self.assertEqual(updated["current_player_id"], "local-human")


if __name__ == "__main__":
    unittest.main()
