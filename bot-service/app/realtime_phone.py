"""Twilio <-> OpenAI native 8 kHz mu-law bridge. No decoding or resampling."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import WebSocket, WebSocketDisconnect
from websockets.asyncio.client import connect

from . import realtime
from .phone import interruption

logger = logging.getLogger(__name__)


class PhoneSession:
    def __init__(self, socket: WebSocket, sid: str, params: dict[str, str], client: httpx.AsyncClient):
        self.socket, self.sid, self.params, self.client = socket, sid, params, client
        self.started = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.messages = [{"role": "assistant", "content": params.get("greeting") or "Hello"}]
        self.turn = self.epoch = self.sequence = 0
        self.version = None
        self.current_input = ""
        self.output = ""
        self.awaiting_playout: tuple[int, str] | None = None
        self.played: dict[str, int] = {}
        self.marks: dict[str, tuple[str, int]] = {}
        self.work: asyncio.Queue[tuple[int, str, Any]] = asyncio.Queue(maxsize=64)
        self.seen: set[str] = set()
        self.requested = -1
        self.responses: dict[str, int] = {}
        self.consulted = -1
        self.ws: Any = None
        self.ending = False
        self.greeted = False

    async def app(self, phase: str, text: str = "") -> dict[str, Any]:
        result = await self.client.post(
            os.environ["VOX_APP_URL"].strip().rstrip("/") + "/api/voice/stream-reply",
            headers={"Authorization": "Bearer " + os.getenv("VOX_BOT_SERVICE_TOKEN", "")},
            json={**{k: self.params[k] for k in ("workspaceId", "agentId", "callSid")},
                  "called": self.params.get("called", ""), "startedAt": self.started,
                  "turn": self.turn, "stateVersion": self.version, "messages": self.messages[-40:],
                  "realtime": phase, "text": text[:4000]},
            timeout=4 if phase == "setup" else 28,
        )
        result.raise_for_status()
        return result.json()

    async def send(self, kind: str, **values: Any) -> None:
        await self.ws.send(json.dumps({"type": kind, **values}))

    async def respond(self, **settings: Any) -> None:
        self.requested = self.epoch
        await self.send("response.create", response={"metadata": {"turn": str(self.epoch)}, **settings})

    async def caller(self) -> None:
        while True:
            event = await self.socket.receive_json()
            if event["event"] == "stop":
                return
            if event["event"] == "media" and not self.ending:
                await self.send("input_audio_buffer.append", audio=event["media"]["payload"])
            if event["event"] == "mark":
                mark = self.marks.pop(event["mark"]["name"], None)
                if mark:
                    item, length = mark
                    self.played[item] = self.played.get(item, 0) + length
                if not self.marks and self.awaiting_playout:
                    epoch, text = self.awaiting_playout
                    self.awaiting_playout = None
                    if epoch == self.epoch:
                        self.work.put_nowait((epoch, "spoken", text))
                if self.ending and not self.marks and self.requested < 0:
                    return

    async def clear(self) -> None:
        if not self.marks:
            return
        item = self.output
        if self.awaiting_playout:
            self.messages.append({"role": "assistant", "content": "[Playback interrupted. The rest may be unheard. Verify before continuing.]"})
            self.awaiting_playout = None
        self.marks.clear()
        await self.socket.send_json({"event": "clear", "streamSid": self.sid})
        if item:
            await self.send("conversation.item.truncate", item_id=item, content_index=0,
                            audio_end_ms=self.played.get(item, 0) // 8)
        self.output = ""

    async def play(self, event: dict[str, Any]) -> None:
        self.output = event["item_id"]
        audio = base64.b64decode(event["delta"])
        for offset in range(0, len(audio), 800):
            part = audio[offset:offset + 800]
            self.sequence += 1
            mark = "rt-" + str(self.sequence)
            self.marks[mark] = (self.output, len(part))
            self.greeted = True
            await self.socket.send_json({"event": "media", "streamSid": self.sid,
                                         "media": {"payload": base64.b64encode(part).decode()}})
            await self.socket.send_json({"event": "mark", "streamSid": self.sid, "mark": {"name": mark}})

    async def provider(self) -> None:
        # Never block this reader on database reads or a business tool.
        while True:
            event = json.loads(await self.ws.recv())
            kind = event["type"]
            if kind == "error":
                if event.get("error", {}).get("code") == "response_cancel_not_active":
                    continue
                raise ValueError("Realtime provider error")
            if kind == "input_audio_buffer.speech_started" and not self.ending:
                self.epoch += 1
                self.current_input = event["item_id"]
                await self.clear()
            elif kind == "conversation.item.input_audio_transcription.failed":
                if event["item_id"] == self.current_input:
                    await self.respond(instructions="Ask the caller to repeat just the unclear part.", tool_choice="none")
            elif kind == "conversation.item.input_audio_transcription.completed" and not self.ending:
                item = event["item_id"]
                text = event.get("transcript", "").strip()[:4000]
                if item in self.seen or not text:
                    continue
                self.seen.add(item)
                if item == self.current_input:
                    self.work.put_nowait((self.epoch, "heard", text))
                else:
                    self.messages.append({"role": "user", "content": text})
            elif kind == "response.created":
                response = event["response"]
                meta = response.get("metadata") or {}
                self.responses[response["id"]] = int(meta.get("turn", self.requested))
            elif kind == "response.output_audio.delta":
                if self.responses.get(event["response_id"]) == self.epoch:
                    await self.play(event)
            elif kind == "response.done":
                response = event["response"]
                epoch = self.responses.pop(response["id"], None)
                if epoch != self.epoch:
                    continue
                self.requested = -1
                if response["status"] == "failed":
                    raise ValueError("Realtime response failed")
                if self.ending:
                    if not self.marks:
                        return
                    continue
                if not self.turn or response["status"] != "completed":
                    continue
                output = response.get("output", [])
                calls = [x for x in output if x["type"] == "function_call"]
                if calls:
                    self.work.put_nowait((epoch, "consult", calls))
                else:
                    spoken = " ".join(c.get("transcript", "") for item in output
                                      for c in item.get("content", []))[:4000].strip()
                    if spoken and self.marks:
                        self.awaiting_playout = (epoch, spoken)
                    elif spoken and self.output and self.played.get(self.output):
                        self.work.put_nowait((epoch, "spoken", spoken))

    async def business(self) -> None:
        while True:
            epoch, phase, value = await self.work.get()
            if phase == "heard":
                self.turn += 1
                self.messages.append({"role": "user", "content": value})
                del self.messages[:-40]
                if epoch != self.epoch or interruption(value) == "stop":
                    continue
                gate = await self.app("heard")
                if gate.get("paused") or gate.get("transferring"):
                    return
                if gate.get("inboxStatus"):
                    self.ending = True
                    await self.respond(instructions="Say only this handoff message: " + gate["reply"], tool_choice="none")
                    continue
                self.version = gate["stateVersion"]
                if epoch != self.epoch:
                    continue
                if gate.get("speed") != self.speed:
                    self.speed = gate["speed"]
                    await self.send("session.update", session={"type": "realtime", "audio": {"output": {"speed": self.speed}}})
                await self.respond()
            elif phase == "consult" and epoch == self.epoch and self.consulted != epoch:
                self.consulted = epoch
                # Never act on invented tool parameters. The signed call and
                # the caller's own transcript are authoritative for the backend.
                if not all(call["name"] == "consult_business" for call in value):
                    raise ValueError("Unknown business tool")
                answer = await self.app("consult")
                if answer.get("paused"):
                    return
                if epoch != self.epoch:
                    self.messages.append({"role": "assistant", "content": "[Not spoken] " + answer["reply"][:3900]})
                    continue
                for call in value:
                    await self.send("conversation.item.create", item={
                        "type": "function_call_output", "call_id": call["call_id"], "output": answer["reply"],
                    })
                await self.respond(tool_choice="none")
            elif phase == "spoken" and epoch == self.epoch:
                result = await self.app("spoken", value)
                if result.get("paused"):
                    return
                self.messages.append({"role": "assistant", "content": value})

    async def run(self) -> None:
        url = "wss://api.openai.com/v1/realtime?" + urlencode({"model": realtime.model()})
        async with connect(url, additional_headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"].strip()},
                           open_timeout=4, close_timeout=1, max_size=4194304) as self.ws:
            info = await self.app("setup")
            self.speed = info["speed"]
            instructions = (
                f"You are {info['name']}, a business phone assistant. {info['personality']}\n"
                f"Languages: {info['language']}. Follow the caller's language, including English or Shona. "
                f"Escalation: {info['escalation']}. {info['presentation']}\n"
                f"{realtime.SOCIAL_VOICE}\n"
                "Respond warmly and briefly. Accept corrections and let the caller interrupt. Check uncertain names, "
                "dates and amounts. Use consult_business before answering ANY company question or doing work. "
                "Only use approved facts returned by that tool. Never invent or assume a booking, price, handoff, "
                "or success. If the caller simply greets you, chats or asks you to change pace, respond directly."
            )
            config = realtime.session(instructions, info["voice"], self.speed, phone=True)
            config.pop("model")
            await self.send("session.update", session=config)
            for _ in range(4):
                event = json.loads(await asyncio.wait_for(self.ws.recv(), 4))
                if event["type"] == "session.updated":
                    break
                if event["type"] == "error":
                    raise ValueError("Realtime setup rejected")
            else:
                raise ValueError("Realtime setup timed out")
            await self.respond(instructions="Say exactly this greeting: " + info["greeting"], tool_choice="none")
            tasks = [asyncio.create_task(fn()) for fn in (self.caller, self.provider, self.business)]
            try:
                done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)


async def run_if_available(call: PhoneSession) -> bool:
    if not realtime.enabled(True) or call.params.get("realtime") != "1":
        return False
    try:
        await call.run()
        return True
    except WebSocketDisconnect:
        return True
    except Exception as exc:
        # Keep credentials, SDP, customer data and provider payloads out of logs.
        logger.warning("Using standard call audio (%s)", type(exc).__name__)
        if call.marks:
            await call.socket.send_json({"event": "clear", "streamSid": call.sid})
        return False
