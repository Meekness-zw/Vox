"""Native audio sessions. Provider credentials stay on the voice service."""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field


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


def session(instructions: str, voice: str, speed: float, phone: bool = False) -> dict[str, Any]:
    # Phone turns wait for the inbox's human handoff / pause decision.
    source: dict[str, Any] = {
        "transcription": {"model": "gpt-4o-mini-transcribe"},
        "turn_detection": {"type": "semantic_vad", "eagerness": "auto",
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
    config = session(offer.instructions, offer.voice, offer.speed)
    try:
        response = await client.post(
            "https://api.openai.com/v1/realtime/calls",
            headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"].strip()},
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
