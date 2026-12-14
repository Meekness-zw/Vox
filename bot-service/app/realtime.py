"""Native audio sessions. Provider credentials stay on the voice service."""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field


SOCIAL_VOICE = (
    "Sound warm, curious and quick-witted within the business's chosen style. "
    "Lead with the answer, quip or useful question. Skip 'Understood', 'Got it', 'Gotcha' and other stock "
    "acknowledgments. Apply a correction directly without a preamble. "
    "If someone jokes, riff briefly on the specific punchline, with a smile in your voice. "
    "Let good news brighten your tone. When it gets serious, slow down, leave the humour behind "
    "and address the specific concern. Never read stage directions. Give people space to respond. "
    "If a caller introduces someone, greet them by name and follow who is addressing whom. "
    "Leave side conversations alone. A shared line never verifies identity or consent. "
    "Respect hesitations, repetitions and restarts. Never finish a sentence unless invited or mention speech difficulties. "
    "A listener's mm-hmm is not approval or a new request. Wait quietly when asked. Do not ask if they are still there. "
    "Never assume an interrupted reply was heard. Keep emphasis, negations and repeated digits. "
    "Answer a quick exchange in a few words. Explain difficult decisions when invited. Avoid automatic follow-up questions, flattery and repeated summaries. "
    "Change tone immediately when a joke becomes a serious concern. No humour about loss or distress. Do not infer feelings from voice alone. "
    "Use the caller's language within the business rules. Understand Zimbabwean English, Shona and mixed expressions without imitating accents. "
    "Resolve obvious slips from context and replace just the detail they correct."
)


def live_enabled() -> bool:
    return enabled() and os.getenv("VOX_LIVE_DROP", "on").lower() not in {"off", "0", "false"}


def enabled(phone: bool = False) -> bool:
    switch = "VOX_REALTIME_CALLS" if phone else "VOX_REALTIME_DROP"
    return bool(os.getenv("OPENAI_API_KEY", "").strip()) and os.getenv(switch, "on").lower() not in {"off", "0", "false"}


def model() -> str:
    return os.getenv("VOX_REALTIME_MODEL", "").strip() or "gpt-realtime"


class Offer(BaseModel):
    sdp: str = Field(min_length=20, max_length=32000)
    instructions: str = Field(min_length=1, max_length=14000)
    voice: Literal["marin", "cedar"] = "marin"
    speed: float = Field(default=1, ge=0.8, le=1.2)
    patience: Literal["fast", "natural", "patient"] = "natural"
    duplex: bool = False
    demo: bool = False
    opening: str = Field(default="", max_length=800)


def live_session(offer: Offer) -> dict[str, Any]:
    """The Live model owns turn-taking. The authenticated app owns all work."""
    settings: dict[str, Any] = {
        "model": "gpt-live-1.1",
        "store": False,
        "audio": {"output": {"voice": "meridian" if offer.voice == "cedar" else "gleam"}},
        "instructions": offer.instructions,
        "delegation": {"type": "client", "acknowledgement_delay_ms": 800},
    }
    if offer.opening:
        settings["input"] = [{"type": "message", "role": "developer", "content": [
            {"type": "input_text", "text": offer.opening}
        ]}]
    return settings


def session(instructions: str, voice: str, speed: float, phone: bool = False, patience: str = "natural") -> dict[str, Any]:
    # Phone turns wait for the inbox's human handoff / pause decision.
    source: dict[str, Any] = {
        "transcription": {"model": "gpt-4o-mini-transcribe",
                          "prompt": "Zimbabwean English and Shona, sometimes mixed. Harare, Bulawayo, Mutare, Chitungwiza, ZiG, EcoCash, ZIMRA. Preserve the speaker's words."},
        "turn_detection": {"type": "semantic_vad", "eagerness": {"fast": "high", "patient": "low"}.get(patience, "auto"),
                           "create_response": not phone, "interrupt_response": True},
    }
    output: dict[str, Any] = {"voice": voice, "speed": speed}
    if phone:
        source["format"] = output["format"] = {"type": "audio/pcmu"}
    else:
        source["noise_reduction"] = {"type": "near_field"}
    return {
        "type": "realtime", "model": model(), "output_modalities": ["audio"],
        "audio": {"input": source, "output": output},
        "instructions": instructions,
        "tools": [{
            "type": "function", "name": "consult_business" if phone else "ask_workspace",
            "description": (
                "Get approved company facts, pricing, availability, appointments, invoices and support. "
                "Use for every business-specific question or request."
                if phone else
                "Ask the authenticated dashboard assistant to read records, reason about this business, "
                "navigate, remember a preference, produce a document or propose an action. "
                "Pass the user's actual request with corrections, never invent permission."
            ),
            "parameters": {"type": "object", "properties": {
                "request": {"type": "string", "description": "The person's request in their own words."}
            }, "required": ["request"], "additionalProperties": False},
        }],
    }


async def negotiate(client: httpx.AsyncClient, offer: Offer) -> dict[str, str]:
    if not enabled():
        raise HTTPException(503, "Realtime voice unavailable")
    if not offer.sdp.startswith("v=0") or "m=audio" not in offer.sdp or "m=video" in offer.sdp:
        raise HTTPException(400, "An audio offer is required")
    headers = {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"].strip()}
    if offer.duplex and live_enabled():
        try:
            live = await client.post(
                "https://api.openai.com/v1/live/sessions", headers=headers,
                json={"session": live_session(offer), "transport": {"type": "webrtc", "sdp": offer.sdp}},
                timeout=5.0,
            )
            live.raise_for_status()
            answer = live.json()["transport"]["sdp"]
            if isinstance(answer, str) and answer.startswith("v=0"):
                return {"sdp": answer, "protocol": "live"}
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            logging.warning("Live voice unavailable (%s). Trying Realtime.", type(exc).__name__)
    config = session(offer.instructions, offer.voice, offer.speed, patience=offer.patience)
    if offer.demo:
        config["tools"] = []
        config["audio"]["input"]["noise_reduction"] = {"type": "far_field"}
    try:
        response = await client.post(
            "https://api.openai.com/v1/realtime/calls",
            headers=headers,
            files={"sdp": (None, offer.sdp), "session": (None, json.dumps(config))},
            timeout=7.0,
        )
        response.raise_for_status()
        if response.text.startswith("v=0"):
            return {"sdp": response.text}
    except httpx.HTTPStatusError as exc:
        logging.warning("Realtime negotiation rejected (HTTP %d)", exc.response.status_code)
    except httpx.HTTPError as exc:
        logging.warning("Realtime negotiation unavailable (%s)", type(exc).__name__)
    raise HTTPException(502, "Realtime voice could not connect")
