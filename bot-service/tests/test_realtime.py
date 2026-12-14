import asyncio
import base64
import json
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi.testclient import TestClient

from app import realtime
from app.main import app
from app.realtime_phone import PhoneSession, run_if_available
from test_conversation import FakeCall


class SessionTests(unittest.TestCase):
    def test_authenticated_audio_only_offer_and_server_session(self):
        offer = {"sdp": "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n", "instructions": "Brief replies."}
        client = TestClient(app)
        headers = {"Authorization": "Bearer service"}
        with patch.dict(os.environ, {"VOX_BOT_SERVICE_TOKEN": "service", "OPENAI_API_KEY": "example",
                                     "VOX_REALTIME_DROP": "on"}), patch("app.main.http_client.post", new_callable=AsyncMock) as post:
            post.return_value = httpx.Response(201, text="v=0\r\nanswer", request=httpx.Request("POST", "https://example.com"))
            self.assertEqual(client.post("/v1/voice/realtime", json=offer).status_code, 401)
            bad = {**offer, "sdp": offer["sdp"] + "m=video 9"}
            self.assertEqual(client.post("/v1/voice/realtime", json=bad, headers=headers).status_code, 400)
            post.assert_not_called()
            response = client.post("/v1/voice/realtime", json=offer, headers=headers)
            self.assertEqual(response.json(), {"sdp": "v=0\r\nanswer"})
            config = json.loads(post.await_args.kwargs["files"]["session"][1])
            self.assertEqual(config["tools"][0]["name"], "ask_workspace")
            self.assertTrue(config["audio"]["input"]["turn_detection"]["interrupt_response"])
            self.assertTrue(config["audio"]["input"]["turn_detection"]["create_response"])
            with patch.dict(os.environ, {"VOX_REALTIME_DROP": "off"}):
                self.assertEqual(client.post("/v1/voice/realtime", json=offer, headers=headers).status_code, 503)
            post.assert_awaited_once()

    def test_live_session_and_guest_fallback(self):
        offer = realtime.Offer(sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111",
                               duplex=True, demo=True, instructions="Hello", opening="Greet Maya.")
        client = AsyncMock()
        request = httpx.Request("POST", "https://example.com")
        client.post.side_effect = [
            httpx.Response(201, json={"transport": {"sdp": "v=0 answer"}}, request=request),
            httpx.Response(503, request=request),
            httpx.Response(201, text="v=0 fallback", request=request),
        ]
        with patch.dict(os.environ, {"OPENAI_API_KEY": "example", "VOX_REALTIME_DROP": "on", "VOX_LIVE_DROP": "on"}):
            result = asyncio.run(realtime.negotiate(client, offer))
            self.assertEqual(result, {"sdp": "v=0 answer", "protocol": "live"})
            config = client.post.await_args.kwargs["json"]["session"]
            self.assertFalse(config["store"])
            self.assertEqual(config["model"], "gpt-live-1.1")
            self.assertEqual(config["input"][0]["content"][0]["text"], offer.opening)
            self.assertEqual(config["delegation"]["type"], "client")
            self.assertEqual(asyncio.run(realtime.negotiate(client, offer)), {"sdp": "v=0 fallback"})
            fallback = json.loads(client.post.await_args.kwargs["files"]["session"][1])
            self.assertEqual(fallback["tools"], [])
            self.assertEqual(fallback["audio"]["input"]["noise_reduction"]["type"], "far_field")

    def test_patience_and_language_hints_never_change_live_protocol(self):
        for mode, level in (("fast", "high"), ("natural", "auto"), ("patient", "low")):
            cfg = realtime.session("Test", "marin", 1, patience=mode)
            self.assertEqual(cfg["audio"]["input"]["turn_detection"]["eagerness"], level)
            self.assertIn("Shona", cfg["audio"]["input"]["transcription"]["prompt"])
            self.assertNotIn("language", cfg["audio"]["input"]["transcription"])
            live = realtime.live_session(realtime.Offer(
                sdp="v=0\\r\\nm=audio 9 UDP/TLS/RTP/SAVPF 111", patience=mode, instructions="Test"))
            self.assertNotIn("input", live["audio"])
            self.assertEqual(live["audio"]["output"]["voice"], "gleam")

    def test_phone_gate_and_native_format(self):
        config = realtime.session("Phone", "cedar", 0.87, True)
        self.assertFalse(config["audio"]["input"]["turn_detection"]["create_response"])
        self.assertEqual(config["audio"]["input"]["format"], {"type": "audio/pcmu"})
        self.assertEqual(config["audio"]["output"]["format"], {"type": "audio/pcmu"})
        self.assertEqual(config["tools"][0]["name"], "consult_business")


class Provider:
    def __init__(self):
        self.input = asyncio.Queue()
        self.output = asyncio.Queue()

    async def send(self, value):
        self.output.put_nowait(json.loads(value))

    async def recv(self):
        return json.dumps(await self.input.get())

    def emit(self, name, **values):
        self.input.put_nowait({"type": name, **values})

    async def next(self):
        return await asyncio.wait_for(self.output.get(), 2)


class BridgeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.call = FakeCall()
        self.provider = Provider()
        self.bridge = PhoneSession(self.call, "sid", {"realtime": "1"}, None)
        self.bridge.ws = self.provider
        self.bridge.speed = 1
        self.tasks = []
        self.addAsyncCleanup(self.finish)

    def start(self, *methods):
        self.tasks.extend(asyncio.create_task(m()) for m in methods)

    async def finish(self):
        for task in self.tasks:
            task.cancel()
        for result in await asyncio.gather(*self.tasks, return_exceptions=True):
            if isinstance(result, Exception):
                raise result

    async def test_history_waits_for_playout_ack(self):
        self.bridge.turn = 1
        self.start(self.bridge.provider, self.bridge.caller)
        p = self.provider
        p.emit("response.created", response={"id": "r", "metadata": {"turn": "0"}})
        audio = base64.b64encode(b"\x10" * 800).decode()
        p.emit("response.output_audio.delta", item_id="out", response_id="r", delta=audio)
        p.emit("response.done", response={"id": "r", "status": "completed",
                                          "output": [{"type": "message", "content": [{"transcript": "The price is fifty."}]}]})
        mark = await self.call.next_event("mark")
        await asyncio.sleep(0)
        self.assertTrue(self.bridge.work.empty())
        self.call.mark(mark["mark"]["name"])
        self.assertEqual(await asyncio.wait_for(self.bridge.work.get(), 1), (0, "spoken", "The price is fifty."))

    async def test_clear_discards_undelivered_transcript(self):
        self.bridge.marks["rt-5"] = ("amount", 800)
        self.bridge.output = "amount"
        self.bridge.awaiting_playout = (0, "The price is fifty.")
        await self.bridge.clear()
        self.assertIsNone(self.bridge.awaiting_playout)
        self.assertNotIn("fifty", self.bridge.messages[-1]["content"])
        self.assertTrue(self.bridge.work.empty())

    async def test_audio_interrupt_and_stale_output(self):
        self.start(self.bridge.provider, self.bridge.caller)
        p = self.provider
        p.emit("response.created", response={"id": "r", "metadata": {"turn": "0"}})
        audio = base64.b64encode(b"\x10" * 1600).decode()
        p.emit("response.output_audio.delta", item_id="out", response_id="r", delta=audio)
        first = await self.call.next_event("mark")
        self.call.mark(first["mark"]["name"])
        await self.call.next_event("mark")
        self.call.events.put_nowait({"event": "media", "media": {"payload": audio}})
        self.assertEqual(await p.next(), {"type": "input_audio_buffer.append", "audio": audio})
        p.emit("input_audio_buffer.speech_started", item_id="input")
        await self.call.next_event("clear")
        self.assertEqual(await p.next(), {"type": "conversation.item.truncate", "item_id": "out",
                                         "content_index": 0, "audio_end_ms": 100})
        p.emit("response.output_audio.delta", item_id="out", response_id="r", delta=audio)
        p.emit("conversation.item.input_audio_transcription.completed", item_id="input", transcript="Stop")
        p.emit("conversation.item.input_audio_transcription.completed", item_id="input", transcript="Stop")
        await asyncio.sleep(0)
        self.assertTrue(self.call.output.empty())
        self.assertEqual(self.bridge.work.qsize(), 1)
        self.start(self.bridge.business)
        await asyncio.sleep(0)
        self.assertTrue(p.output.empty())

    async def test_business_tool_once_and_handoff(self):
        bridge = self.bridge
        bridge.app = AsyncMock(side_effect=[{"stateVersion": 1, "speed": 1}, {"reply": "We open at nine."},
                                            {}, {"paused": True}])
        self.start(bridge.business)
        bridge.work.put_nowait((0, "heard", "What time do you open?"))
        self.assertEqual((await self.provider.next())["type"], "response.create")
        for _ in range(2):
            bridge.work.put_nowait((0, "consult", [{"name": "consult_business", "call_id": "c"}]))
        self.assertEqual((await self.provider.next())["item"]["output"], "We open at nine.")
        self.assertEqual((await self.provider.next())["response"]["tool_choice"], "none")
        bridge.work.put_nowait((0, "spoken", "We open at nine."))
        bridge.work.put_nowait((0, "heard", "Get me a human"))
        await asyncio.wait_for(self.tasks[0], 1)
        self.assertEqual([c.args[0] for c in bridge.app.await_args_list], ["heard", "consult", "spoken", "heard"])
        self.assertTrue(self.provider.output.empty())

    async def test_late_tool_result_stays_silent(self):
        bridge = self.bridge
        started, release = asyncio.Event(), asyncio.Event()

        async def delayed(phase):
            started.set()
            await release.wait()
            return {"reply": "Old answer"}

        bridge.app = delayed
        self.start(bridge.business)
        bridge.work.put_nowait((0, "consult", [{"name": "consult_business", "call_id": "q"}]))
        await asyncio.wait_for(started.wait(), 1)
        bridge.epoch += 1
        release.set()
        await asyncio.sleep(0)
        self.assertTrue(self.provider.output.empty())
        self.assertEqual(bridge.messages[-1]["content"], "[Not spoken] Old answer")

    async def test_outage_releases_bridge_to_backup(self):
        self.bridge.run = AsyncMock(side_effect=TimeoutError())
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test", "VOX_REALTIME_CALLS": "on"}):
            self.assertFalse(await run_if_available(self.bridge))
            self.bridge.run.assert_awaited_once()
            self.bridge.params.pop("realtime")
            self.assertFalse(await run_if_available(self.bridge))
            self.bridge.run.assert_awaited_once()
