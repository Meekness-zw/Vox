"""Real-time audio helpers for bidirectional Twilio calls."""
from __future__ import annotations

import asyncio
import audioop
import base64
import logging
import re
from collections import deque
from typing import AsyncIterator, Optional

from fastapi import WebSocket


def interruption(text: str) -> str:
    """Only classify whole interjections. 'Yeah, but ...' is a new turn."""
    words = re.sub(r"[^\w']+", " ", text.lower().replace("’", "'")).strip()
    if re.fullmatch(r"(?:m+ ?h+m+|u+h+ hu+h+|yeah|okay|ok|right|i see|sure|exactly|absolutely|go on|carry on|keep going|ehe|zvakanaka)", words):
        return "continue"
    if re.fullmatch(r"(?:(?:okay|hold on) )?(?:no|kwete|wait|(?:s |st )+stop|give me (?:a|one) (?:moment|minute|second)|let me explain|can i say something)", words):
        return "stop"
    if re.fullmatch(r"(?:(?:wait|stop|pause|hold on) )*(?:(?:can|could|would|will) you )?(?:please )?(?:stop(?: talking| speaking)?|pause|wait(?: a (?:moment|second|minute))?|hold on|hang on|one moment|chimbomira|mira)(?: please| now)?", words):
        return "stop"
    return "turn"


def unfinished(text: str) -> bool:
    if re.search(r"\?\s*(?:um+|uh+|erm+)?[.! ]*$", text, re.I):
        return False
    return bool(re.search(
        r"(?:\b(?:um+|uh+|er+m*|and|then|or|but|because|i meant|i mean|i need to|i want to(?: create)?|"
        r"i was trying to|let me think|ndinoda|asi|the thing is|you know|i need a|how do i put this|"
        r"book it for|actually|i was thinking of|what i meant was)|\b(i|to|we|can you|i was)(?:[, ]+\1)+|…|\.\.\.)[.,! ]*$",
        text, re.I))


class Utterance:
    """Use audio duration (8 kHz mu-law), independent of packet size."""
    def __init__(self) -> None:
        self.pre_roll: deque[bytes] = deque(maxlen=10)
        self.audio = bytearray()
        self.voiced = self.quiet = 0

    def feed(self, chunk: bytes) -> Optional[bytes]:
        loud = audioop.rms(audioop.ulaw2lin(chunk, 2), 2) > 300
        if not self.audio:
            self.pre_roll.append(chunk)
            self.voiced = self.voiced + len(chunk) if loud else 0
            if self.voiced < 480:  # 60 ms, with a little context before onset
                return None
            self.audio.extend(b"".join(self.pre_roll))
            self.pre_roll.clear()
        else:
            self.audio.extend(chunk)
            if loud:
                self.voiced += len(chunk)
                self.quiet = 0
            else:
                self.quiet += len(chunk)
        if self.quiet < 4800 and len(self.audio) < 320000:  # 600 ms or 40 s
            return None
        result = bytes(self.audio) if self.voiced >= 960 else b""
        self.audio.clear()
        self.voiced = self.quiet = 0
        return result


class Playback:
    """Track audio actually played, including audio buffered after TTS ends.

    Mark each small chunk. A tentative interruption clears the remote buffer
    and retains unplayed chunks locally. Old marks returned by clear cannot
    acknowledge a resumed chunk because it is sent with a fresh number.
    """
    def __init__(self, socket: WebSocket, sid: str) -> None:
        self.socket = socket
        self.sid = sid
        self.sequence = 0
        self.in_flight: dict[str, bytes] = {}
        self.buffer: deque[bytes] = deque()
        self.paused = False
        self.lock = asyncio.Lock()
        self.task: Optional[asyncio.Task[None]] = None

    @property
    def active(self) -> bool:
        return bool(self.in_flight or self.buffer or (self.task and not self.task.done()))

    async def _send(self, chunk: bytes) -> None:
        self.sequence += 1
        mark = str(self.sequence)
        self.in_flight[mark] = chunk
        await self.socket.send_json({"event": "media", "streamSid": self.sid,
                                     "media": {"payload": base64.b64encode(chunk).decode()}})
        await self.socket.send_json({"event": "mark", "streamSid": self.sid, "mark": {"name": mark}})

    async def _play(self, chunks: AsyncIterator[bytes]) -> None:
        try:
            async for chunk in chunks:
                async with self.lock:
                    if self.paused:
                        self.buffer.append(chunk)
                    else:
                        await self._send(chunk)
        except Exception:
            logging.exception("Call audio playback failed")

    def start(self, chunks: AsyncIterator[bytes]) -> None:
        self.task = asyncio.create_task(self._play(chunks))

    async def pause(self) -> None:
        async with self.lock:
            if self.paused or not self.active:
                return
            self.paused = True
            if self.in_flight:
                self.buffer.extend(self.in_flight.values())
                self.in_flight.clear()
                await self.socket.send_json({"event": "clear", "streamSid": self.sid})

    async def resume(self) -> None:
        async with self.lock:
            self.paused = False
            while self.buffer:
                await self._send(self.buffer.popleft())

    async def stop(self) -> None:
        await self.pause()
        if self.task and not self.task.done():
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        self.paused = False
        self.buffer.clear()
