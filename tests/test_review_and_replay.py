"""Tests for P1-02: persisted match snapshots, step-by-step replay, engine eval, and AI review."""

from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from app import database, framework, main
from app.npc_controller import run_current_npc_turn
from app.npc_personas import NpcPersona
from app.npc_scheduler import NpcTurnScheduler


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


class ReviewAndReplayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="duel-p1-02-")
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
                app=local_app, client=("127.0.0.1", 45680)
            ),
            base_url="http://127.0.0.1",
        )
        self.addAsyncCleanup(self.client.aclose)

    async def test_board_replay_engine_eval_review_and_reopen(self):
        # Create human vs extreme TicTacToe NPC.
        created = await self.client.post(
            "/api/rooms",
            json={
                "game_type": "tictactoe",
                "match_mode": "human_ai",
                "difficulty": "extreme",
                "mode": "human_first",
                "ai_players": [],
                "fill_with_npcs": True,
            },
        )
        self.assertEqual(created.status_code, 200, created.text)
        room = created.json()["room"]
        room_id = room["room_id"]

        # Review must be rejected while game is still playing.
        early = await self.client.post(f"/api/rooms/{room_id}/review", json={"use_ai": False})
        self.assertEqual(early.status_code, 409)

        # Human plays suboptimal edge moves while extreme NPC plays optimally to win.
        for move in ({"row": 0, "col": 1}, {"row": 0, "col": 2}, {"row": 2, "col": 0}, {"row": 2, "col": 1}):
            cur = framework.get_room(room_id, read_only=True)
            if cur["status"] == "finished":
                break
            if cur["current_player_id"] == "local-human":
                # Pick first empty cell from preferred blunder list, or any empty.
                board = cur["board_state"]["board"]
                chosen = move if board[move["row"]][move["col"]] is None else next(
                    {"row": r, "col": c} for r in range(3) for c in range(3) if board[r][c] is None
                )
                r = await self.client.post(
                    f"/api/rooms/{room_id}/move",
                    json={"move": chosen, "revision": cur["revision"], "message": "我走这里"},
                )
                self.assertEqual(r.status_code, 200, r.text)
            cur = framework.get_room(room_id, read_only=True)
            if cur["status"] == "playing" and cur["current_player_id"] != "local-human":
                await run_current_npc_turn(room_id)

        final = framework.get_room(room_id, read_only=True)
        self.assertEqual(final["status"], "finished")

        # Fetch replay before review generation.
        replay_resp = await self.client.get(f"/api/rooms/{room_id}/replay")
        self.assertEqual(replay_resp.status_code, 200, replay_resp.text)
        replay = replay_resp.json()["replay"]
        self.assertTrue(replay["supports_engine_eval"])
        self.assertEqual(replay["frame_count"], final["revision"] + 1)
        self.assertIsNone(replay["review"])
        # Every frame must have an engine_eval for TicTacToe.
        self.assertTrue(all(f["engine_eval"] is not None for f in replay["frames"]))
        # Chat interaction recorded on move 1.
        self.assertTrue(any(ev.get("text") == "我走这里" for ev in replay["frames"][1]["interactions"]))

        # Generate post-game review.
        rev_resp = await self.client.post(f"/api/rooms/{room_id}/review", json={"use_ai": False})
        self.assertEqual(rev_resp.status_code, 200, rev_resp.text)
        review = rev_resp.json()["review"]
        self.assertTrue(review["summary"])
        self.assertTrue(len(review["turning_points"]) >= 1)
        self.assertTrue(len(review["highlights"]) >= 1)
        self.assertTrue(len(review["improvements"]) >= 1)
        self.assertTrue(len(review["engine_curve"]) == final["revision"] + 1)
        # Improvements should include candidate moves with reasons.
        self.assertTrue(
            any(len(imp.get("candidates", [])) >= 1 for imp in review["improvements"])
        )

        # Reopening replay returns the persisted review and /api/reviews lists has_review=True.
        reopened = await self.client.get(f"/api/rooms/{room_id}/replay")
        self.assertEqual(reopened.status_code, 200)
        self.assertEqual(reopened.json()["replay"]["review"]["summary"], review["summary"])

        listing = await self.client.get("/api/reviews")
        self.assertEqual(listing.status_code, 200)
        found = next((r for r in listing.json()["rooms"] if r["room_id"] == room_id), None)
        self.assertIsNotNone(found)
        self.assertTrue(found["has_review"])

    async def test_hidden_information_rules_strictly_enforced_in_replay(self):
        # Test Texas Hold'em (hidden hole cards) in AI-vs-AI mode from seat 0's perspective.
        created = await self.client.post(
            "/api/rooms",
            json={
                "game_type": "texas_holdem",
                "match_mode": "ai_vs_ai",
                "difficulty": "expert",
                "mode": "random",
            },
        )
        self.assertEqual(created.status_code, 200, created.text)
        room_id = created.json()["room"]["room_id"]
        seat0_id = created.json()["room"]["participants"][0]["player_id"]
        seat1_id = created.json()["room"]["participants"][1]["player_id"]

        async def no_sleep(_s: float) -> None:
            return None

        scheduler = NpcTurnScheduler(visible_action_delay_seconds=0.0, action_sleeper=no_sleep)
        await scheduler.start()
        try:
            await scheduler.schedule(room_id)
            for _ in range(200):
                if framework.get_room(room_id, read_only=True)["status"] == "finished":
                    break
                await asyncio.sleep(0.01)
        finally:
            await scheduler.shutdown()

        final = framework.get_room(room_id, read_only=True)
        self.assertEqual(final["status"], "finished")

        replay_resp = await self.client.get(
            f"/api/rooms/{room_id}/replay", params={"perspective": seat0_id}
        )
        self.assertEqual(replay_resp.status_code, 200, replay_resp.text)
        replay = replay_resp.json()["replay"]
        self.assertGreaterEqual(len(replay["frames"]), 2)

        # Intermediate frames must NEVER leak opponent's hole cards or raw deck.
        for frame in replay["frames"][:-1]:
            pub = frame["board_state"]
            self.assertNotIn("deck", pub)
            self.assertNotIn("hole_cards", pub)
            priv = frame["private_state"]
            # Viewer's private_state must not contain opponent's player_id keys with cards.
            self.assertNotIn(seat1_id, priv.get("hole_cards_by_player", {}))

        # Review generation works cleanly for hidden-info card games too.
        rev_resp = await self.client.post(
            f"/api/rooms/{room_id}/review",
            json={"perspective": seat0_id, "use_ai": False},
        )
        self.assertEqual(rev_resp.status_code, 200, rev_resp.text)
        review = rev_resp.json()["review"]
        self.assertTrue(review["summary"])
        self.assertTrue(len(review["turning_points"]) >= 1)

    async def test_bomb_plane_replay_masks_opponent_placement_moves(self):
        created = await self.client.post(
            "/api/rooms",
            json={
                "game_type": "bomb_plane",
                "match_mode": "ai_vs_ai",
                "difficulty": "expert",
                "mode": "random",
            },
        )
        self.assertEqual(created.status_code, 200, created.text)
        room_id = created.json()["room"]["room_id"]
        seat0_id = created.json()["room"]["participants"][0]["player_id"]
        seat1_id = created.json()["room"]["participants"][1]["player_id"]

        # Run the first two placement turns.
        for _ in range(2):
            await run_current_npc_turn(room_id)

        replay_resp = await self.client.get(
            f"/api/rooms/{room_id}/replay", params={"perspective": seat0_id}
        )
        self.assertEqual(replay_resp.status_code, 200, replay_resp.text)
        frames = replay_resp.json()["replay"]["frames"]
        opp_placement_frames = [
            f for f in frames
            if f.get("actor") and f["actor"]["player_id"] == seat1_id
        ]
        self.assertTrue(opp_placement_frames)
        # Opponent's secret plane placement move payload MUST be masked for seat0!
        for frame in opp_placement_frames:
            self.assertIsNone(frame["move"])
            self.assertNotIn("planes", frame["board_state"])


if __name__ == "__main__":
    unittest.main()
