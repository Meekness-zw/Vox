import asyncio
import base64
import os
import unittest
from unittest.mock import AsyncMock, Mock, patch

from app.main import model_reply, offline_reply, run_call, system_prompt
from app.phone import Playback, Utterance, interruption, unfinished
from test_main import request


class FakeCall:
    def __init__(self):
        self.events = asyncio.Queue()
        self.output = asyncio.Queue()

    async def receive_json(self):
        return await self.events.get()

    async def send_json(self, data):
        self.output.put_nowait(data)

    async def next_event(self, kind):
        while True:
            event = await asyncio.wait_for(self.output.get(), 1)
            if event["event"] == kind:
                return event

    def say(self, frames=18):
        for sample in [b"\x10"] * frames + [b"\xff"] * 30:
            self.events.put_nowait({"event": "media", "media": {
                "payload": base64.b64encode(sample * 160).decode(),
            }})

    def mark(self, name):
        self.events.put_nowait({"event": "mark", "mark": {"name": name}})


async def audio(text, voice, speed):
    yield text.encode()


class PhoneTests(unittest.IsolatedAsyncioTestCase):
    def test_stutters_and_waits(self):
        for word in ["Okay, wait", "No", "Give me a second", "Hold on, give me a moment.", "St-stop"]:
            self.assertEqual(interruption(word), "stop", word)
        for word in ["Sure", "Exactly", "Absolutely", "Ehe"]:
            self.assertEqual(interruption(word), "continue", word)
        for phrase in ["I, I, I", "Can you, can you", "I was trying to", "I want to create", "ndinoda"]:
            self.assertTrue(unfinished(phrase), phrase)
        self.assertFalse(unfinished("How much is it? Um."))

    def test_voice_detection_and_interjections(self):
        vad = Utterance()
        for _ in range(4):
            self.assertIsNone(vad.feed(b"\x10" * 160))
        for _ in range(29):
            self.assertIsNone(vad.feed(b"\xff" * 160))
        self.assertEqual(vad.feed(b"\xff" * 160), b"")  # too short
        self.assertEqual(interruption("Mm-hmm."), "continue")
        self.assertEqual(interruption("Ehe!"), "continue")
        self.assertEqual(interruption("Wait."), "stop")
        self.assertEqual(interruption("Wait, stop talking!"), "stop")
        self.assertEqual(interruption("Chimbomira"), "stop")
        self.assertEqual(interruption("Yeah, but make that Tuesday"), "turn")
        self.assertEqual(interruption("Wait, which price?"), "turn")
        self.assertTrue(unfinished("I'd like to, um..."))
        self.assertFalse(unfinished("How much is it?"))

    async def test_playback_tracks_unheard_audio_after_tts_has_finished(self):
        call = FakeCall()
        player = Playback(call, "sid")

        async def two_chunks():
            yield b"heard"
            yield b"unheard"

        player.start(two_chunks())
        await player.task
        self.assertTrue(player.active)
        first = await call.next_event("mark")
        player.in_flight.pop(first["mark"]["name"])
        second = await call.next_event("mark")
        await player.pause()
        await call.next_event("clear")
        await player.resume()
        resumed = await call.next_event("media")
        self.assertEqual(base64.b64decode(resumed["media"]["payload"]), b"unheard")
        player.in_flight.pop(second["mark"]["name"], None)  # delayed clear ack
        self.assertTrue(player.active)
        await player.stop()
        self.assertFalse(player.active)

    async def start_call(self, transcripts, reply):
        call = FakeCall()
        for name, replacement in [
            ("transcribe_mulaw", AsyncMock(side_effect=[(t, "en") for t in transcripts])),
            ("streamed_bot_reply", reply), ("call_audio", audio),
        ]:
            mock = patch("app.main." + name, new=replacement)
            mock.start()
            self.addCleanup(mock.stop)
        task = asyncio.create_task(run_call(call, "sid", {"greeting": "Hello"}))

        async def end():
            call.events.put_nowait({"event": "stop"})
            await asyncio.wait_for(task, 1)

        self.addAsyncCleanup(end)
        return call

    async def test_correction_during_reasoning_suppresses_old_speech(self):
        entered, release = asyncio.Event(), asyncio.Event()
        requests = []

        async def reply(params, messages, started, mode, turn):
            requests.append((messages, turn))
            if turn == 1:
                entered.set()
                await release.wait()
                return "Monday answer", False, False, 1
            return "Tuesday answer", False, False, 0.87

        call = await self.start_call(["Monday", "Actually Tuesday"], reply)
        greeting = await call.next_event("mark")
        call.mark(greeting["mark"]["name"])
        call.say()
        await asyncio.wait_for(entered.wait(), 1)
        call.say()
        await asyncio.sleep(0)  # give the receiver the new audio before the first answer
        release.set()
        spoken = await call.next_event("media")
        self.assertEqual(base64.b64decode(spoken["media"]["payload"]), b"Tuesday answer")
        self.assertEqual([turn for _, turn in requests], [1, 2])
        self.assertEqual(requests[1][0][-1]["content"], "Actually Tuesday")
        self.assertTrue(requests[1][0][-2]["content"].startswith("[Not spoken]"))

    async def test_backchannel_resumes_then_stop_clears_without_new_reply(self):
        reply = AsyncMock(return_value=("Unused", False, False, 1))
        call = await self.start_call(["mm-hmm", "stop"], reply)
        first = await call.next_event("mark")
        call.say()
        await call.next_event("clear")
        replay = await call.next_event("media")
        self.assertEqual(base64.b64decode(replay["media"]["payload"]), b"Hello")
        call.mark(first["mark"]["name"])
        call.say(10)
        await call.next_event("clear")
        reply.assert_not_called()

    async def test_pause_followed_by_continuation_is_one_turn(self):
        reply = AsyncMock(return_value=("Thanks", False, False, 1))
        call = await self.start_call(["I want to, um", "book a visit"], reply)
        await call.next_event("mark")
        call.say()
        await call.next_event("clear")
        call.say()
        await call.next_event("media")
        reply.assert_awaited_once()
        self.assertEqual(reply.await_args.args[1][-1]["content"], "I want to, um book a visit")


class ReplyTests(unittest.IsolatedAsyncioTestCase):
    def test_offline_greeting_does_not_swallow_question_or_substring(self):
        self.assertIn("HOURS:", offline_reply(request(content="Hi, what are your hours?")))
        self.assertIn("HOURS:", offline_reply(request(content="Hours this week?")))

    async def test_customer_model_personality_reasoning_and_tool_follow_up(self):
        req = request(content="Compare your options for me")
        req.presentation = "Guide them one step at a time."
        prompt = system_prompt(req)
        for part in [req.presentation, req.agent.personality, req.agent.system_prompt, "latest correction", "mispronunciations"]:
            self.assertIn(part, prompt)
        response = Mock()
        response.json.return_value = {"choices": [{"message": {"content": "An answer"}}]}
        with patch.dict(os.environ, {"AI_GATEWAY_API_KEY": "", "OPENAI_API_KEY": "test", "VOX_BOT_DEEP_MODEL": "gpt-5-test", "VOX_OPENAI_MODEL": "quick"}), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=response)
        ) as post:
            await model_reply(req)
            deep = post.await_args.kwargs["json"]
            self.assertEqual(deep["model"], "gpt-5-test")
            self.assertEqual(deep["reasoning_effort"], "medium")
            self.assertNotIn("temperature", deep)
            req.messages[-1].content = "What are your hours?"
            await model_reply(req)
            self.assertEqual(post.await_args.kwargs["json"]["model"], "quick")
            self.assertIn("tools", post.await_args.kwargs["json"])
            req.messages[-1].content = "[TOOL_RESULT] book_appointment: {}"
            await model_reply(req)
            self.assertNotIn("tools", post.await_args.kwargs["json"])
