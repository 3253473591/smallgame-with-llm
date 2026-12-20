import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx

_saved_environment = {name: os.environ.get(name) for name in ("DUEL_DB_PATH", "DUEL_NPC_PERSONAS_DIR")}
from app.local_gateway import app
for _name, _value in _saved_environment.items():
    if _value is None:
        os.environ.pop(_name, None)
    else:
        os.environ[_name] = _value


class DrawGuessRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_game_and_drawing_theme_stylesheets_are_served(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 1234)),
            base_url="http://127.0.0.1",
        ) as client:
            for url in ("/static/unified.css?v=1.0.0", "/unified.css"):
                with self.subTest(url=url):
                    response = await client.get(url)
                    self.assertEqual(response.status_code, 200)
                    self.assertIn("text/css", response.headers["content-type"])
                    self.assertIn("var(--sg-", response.text)

    async def test_catalog_includes_drawing_game(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 1234)),
            base_url="http://127.0.0.1",
        ) as client:
            games = (await client.get("/api/games/catalog")).json()["games"]
            self.assertEqual(len(games), 36)
            self.assertEqual(games[-1]["game_type"], "draw_guess")
            self.assertEqual(games[-1]["play_url"], "/?game=draw_guess")

    async def test_recording_query_and_mcp_credentials_reach_worker(self):
        response = httpx.Response(200, json={"ok": True}, headers={"Content-Disposition": "attachment; filename=game.json"})
        with patch("app.draw_guess_routes.request_provider", new=AsyncMock(return_value=response)) as worker:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 1234)),
                base_url="http://127.0.0.1",
            ) as client:
                result = await client.get("/api/draw-guess/recording?id=game-1", cookies={"drawguess": "test"})
                self.assertEqual(result.status_code, 200)
                self.assertEqual(worker.await_args.kwargs["query"], [("id", "game-1")])
                self.assertEqual(worker.await_args.kwargs["cookie"], "test")
                self.assertIn("attachment", result.headers["content-disposition"])
                result = await client.post(
                    "/api/draw-guess/mcp/status", json={"playerId": "test"},
                    headers={"Authorization": "Bearer test-key", "X-Game-Request": "1"},
                )
                self.assertEqual(result.status_code, 200)
                self.assertEqual(worker.await_args.kwargs["authorization"], "Bearer test-key")
                self.assertEqual((await client.post("/api/draw-guess/mcp/status", json={})).status_code, 403)
                self.assertEqual((await client.post("/api/draw-guess/platform-turn", json={})).status_code, 404)
