import json
import os
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

from app import shared_ai
from app.npc_providers import NpcDecisionRequest, SharedAiNpcProvider
from app.npc_personas import load_personas, select_personas


class SharedAiTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.environment = patch.dict(os.environ, {
            "DUEL_SHARED_AI_ENABLED": "1",
            "DRAW_GUESS_DATA_DIR": self.directory.name,
            "DUEL_NPC_PERSONAS_DIR": str(shared_ai.ROOT / "local" / "npc_personas"),
        })
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.roster = {
            "players": [
                {"id": "chatgpt", "name": "GPT", "provider": "compatible", "enabled": True,
                 "baseUrl": "http://127.0.0.1:8000/v1", "hasKey": False, "characterId": "chatgpt"},
                {"id": "mcp-codex", "name": "Codex", "provider": "mcp", "enabled": True},
                {"id": "disabled", "name": "Disabled", "provider": "compatible", "enabled": False},
            ],
            "characters": [{"id": "chatgpt", "personality": "白龙队长", "modelUrl": "/models/gpt.json"}],
        }
        Path(self.directory.name, "platform-roster.json").write_text(json.dumps(self.roster), encoding="utf-8")

    async def test_npc_uses_shared_player_and_preserves_decision_contract(self):
        provider = SharedAiNpcProvider()
        self.assertTrue(provider.available)
        request = NpcDecisionRequest(
            persona={"id": "shared-chatgpt", "persona": "白龙队长"},
            game_rules="选择合法行动", participants=[], public_state={}, private_state={},
            recent_public_events=[], public_actions=[], legal_actions=[{"action_id": "x"}],
        )
        with patch.object(shared_ai, "request_provider", new=AsyncMock(return_value=httpx.Response(
            200, json={"decision": {"action_id": "x", "message": "轮到你了"}}
        ))) as api:
            result = await provider.decide(request)
            sent = json.loads(api.await_args.kwargs["content"])
        self.assertEqual(sent["playerId"], "chatgpt")
        self.assertEqual(sent["reasoningEffort"], "low")
        self.assertEqual(result.action_id, "x")
        self.assertEqual([p["id"] for p in shared_ai.configured_api_players()], ["chatgpt"])

        for difficulty, effort in (("advanced", "medium"), ("expert", "high"), ("extreme", "max")):
            with self.subTest(difficulty=difficulty), patch.object(
                shared_ai, "request_provider", new=AsyncMock(return_value=httpx.Response(
                    200, json={"decision": {"action_id": "x", "message": None}}
                ))
            ) as api:
                await provider.decide(replace(request, difficulty=difficulty))
                sent = json.loads(api.await_args.kwargs["content"])
                self.assertEqual(sent["difficulty"], difficulty)
                self.assertEqual(sent["reasoningEffort"], effort)

    async def test_persona_inventory_reuses_enabled_character(self):
        selected = select_personas(1)
        self.assertEqual(selected[0].id, "shared-chatgpt")
        self.assertEqual(selected[0].character_id, "chatgpt")
        self.assertEqual(selected[0].persona, "白龙队长")
        self.assertIn("shared-chatgpt", [p.id for p in load_personas()])
