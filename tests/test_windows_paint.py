"""Tests for P2-01: Windows Paint external editing session, sync, and cleanup."""

from __future__ import annotations

import base64
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from app import windows_paint
from app.local_gateway import app as local_app


class WindowsPaintTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="p2-paint-")
        self.addCleanup(self.tmp.cleanup)
        self.dir_patch = patch.object(
            windows_paint, "PAINT_SESSION_DIR", Path(self.tmp.name)
        )
        self.dir_patch.start()
        self.addCleanup(self.dir_patch.stop)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(
                app=local_app, client=("127.0.0.1", 45681)
            ),
            base_url="http://127.0.0.1",
        )
        self.addAsyncCleanup(self.client.aclose)

    async def test_session_create_sync_import_reject_invalid_and_cleanup(self):
        # Create blank session without launching GUI.
        res = await self.client.post("/api/paint/session", json={"launch": False})
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        sid = data["session_id"]
        file_path = Path(data["file_path"])
        self.assertTrue(file_path.is_file())
        self.assertTrue(file_path.read_bytes().startswith(windows_paint.PNG_MAGIC))

        # Use the decimal token so a browser never rounds nanoseconds to a float.
        os.utime(file_path, ns=(1_700_000_000_000_000_100,) * 2)
        current = await self.client.get(f"/api/paint/session/{sid}")
        data = current.json()
        self.assertIsInstance(data["mtime_token"], str)
        self.assertEqual(int(data["mtime_token"]), file_path.stat().st_mtime_ns)
        poll1 = await self.client.get(
            f"/api/paint/session/{sid}",
            params={"since_mtime_ns": data["mtime_token"]},
        )
        self.assertEqual(poll1.status_code, 200)
        self.assertFalse(poll1.json()["changed"])

        # Simulate external Paint edit + save (new PNG bytes & later mtime).
        edited_png = windows_paint._blank_white_png(32, 32)
        time.sleep(0.02)
        file_path.write_bytes(edited_png)

        poll2 = await self.client.get(
            f"/api/paint/session/{sid}",
            params={"since_mtime_ns": data["mtime_token"]},
        )
        self.assertEqual(poll2.status_code, 200)
        self.assertTrue(poll2.json()["changed"])
        self.assertEqual(int(poll2.json()["mtime_token"]), file_path.stat().st_mtime_ns)
        self.assertTrue(poll2.json()["image"].startswith("data:image/png;base64,"))
        self.assertEqual(
            base64.b64decode(poll2.json()["image"].split(",", 1)[1]),
            edited_png,
        )

        # Reject invalid session IDs and non-PNG imports.
        bad_id = await self.client.get("/api/paint/session/..bad")
        self.assertEqual(bad_id.status_code, 400)
        bad_png = await self.client.post(
            f"/api/paint/session/{sid}/import",
            json={"image": "data:image/png;base64,bm90LWEtcG5n"},
        )
        self.assertEqual(bad_png.status_code, 400)

        # Valid clipboard/paste import succeeds.
        good_import = await self.client.post(
            f"/api/paint/session/{sid}/import",
            json={"image": windows_paint._encode_png_data_url(edited_png)},
        )
        self.assertEqual(good_import.status_code, 200, good_import.text)

        # Close cleans up temp file.
        closed = await self.client.post(f"/api/paint/session/{sid}/close")
        self.assertEqual(closed.status_code, 200)
        self.assertTrue(closed.json()["deleted"])
        self.assertFalse(file_path.exists())

    async def test_windows_paint_launch_passes_only_the_session_file(self):
        with patch.object(windows_paint, "find_mspaint_executable", return_value="mspaint.exe"), patch.object(
            windows_paint.subprocess, "Popen"
        ) as launch:
            launch.return_value.pid = 12345
            res = await self.client.post("/api/paint/session", json={"launch": True})
        self.assertEqual(res.status_code, 200, res.text)
        data = res.json()
        self.assertTrue(data["launched"])
        self.assertEqual(data["pid"], 12345)
        self.assertEqual(launch.call_args.args[0], ["mspaint.exe", data["file_path"]])
        await self.client.post(f"/api/paint/session/{data['session_id']}/close")


if __name__ == "__main__":
    unittest.main()
