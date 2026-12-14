import asyncio
import os
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

from app import main


class TaskClockTests(IsolatedAsyncioTestCase):
    async def test_clock_requires_opt_in_and_https(self):
        for enabled, base in (("0", "https://example.invalid"), ("1", "http://example.invalid")):
            with patch.dict(os.environ, VOX_TASK_CLOCK=enabled, VOX_APP_URL=base, CRON_SECRET="test"):
                with patch.object(main, "task_clock", new_callable=AsyncMock) as clock:
                    async with main.lifespan(main.app):
                        await asyncio.sleep(0)
                    clock.assert_not_called()

    async def test_clock_stops_with_service(self):
        called = asyncio.Event()
        stopped = asyncio.Event()

        async def run(url, secret):
            self.assertEqual(url, "https://example.invalid/api/automation/tasks")
            self.assertEqual(secret, "unit-test")
            called.set()
            try:
                await asyncio.sleep(30)
            finally:
                stopped.set()

        with patch.dict(os.environ, VOX_TASK_CLOCK="1", VOX_APP_URL="https://example.invalid/", CRON_SECRET="unit-test", VOX_BOT_SERVICE_TOKEN=""):
            with patch.object(main, "task_clock", run):
                async with main.lifespan(main.app):
                    await asyncio.wait_for(called.wait(), 2)
                self.assertTrue(stopped.is_set())


    def test_scoped_clock_key(self):
        with patch.dict(os.environ, VOX_BOT_SERVICE_TOKEN="example"):
            self.assertEqual(main.task_secret(), "d80c365411eae61010da6e7a19730e3cea09ff0af2404544bb175a29e0c6c1ab")
