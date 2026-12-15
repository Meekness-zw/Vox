import logging
import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import (
    AgentConfig,
    MAX_BODY_BYTES,
    Message,
    ReplyRequest,
    app,
    authorize,
    choose_call_language,
    offline_reply,
    stream_token_valid,
)


def request(language: str = "English + Shona", content: str = "hello") -> ReplyRequest:
    return ReplyRequest(
        workspace_id="ws_test",
        agent=AgentConfig(
            id="ag_test", name="Test", type="voice", language=language,
            personality="helpful", greeting="Hello from Test", businessHours="Mon-Fri",
            escalation="Offer a human", systemPrompt="Be accurate",
        ),
        messages=[Message(role="user", content=content)],
        knowledge="HOURS: Monday to Friday 09:00 to 17:00\nSERVICES: Repairs",
        channel="voice",
    )


class LogTests(unittest.TestCase):
    def test_logs_need_the_token_and_hide_keys(self):
        with patch.dict(os.environ, {"VOX_BOT_SERVICE_TOKEN": "secret"}):
            logging.getLogger("vox.bot").warning("Provider said no to Bearer abcdefghijklmnop")
            client = TestClient(app)
            self.assertEqual(client.get("/v1/logs").status_code, 401)
            response = client.get("/v1/logs?search=provider said", headers={"Authorization": "Bearer secret"})
            self.assertEqual(response.status_code, 200)
            self.assertIn("[key]", response.json()["entries"][0]["message"])
            self.assertNotIn("abcdefghijklmnop", response.text)


class CompanyDemoTests(unittest.TestCase):
    def setUp(self):
        self.body = request(content="Can you create an invoice for me?").model_dump(by_alias=True)
        self.body["workspace_id"] = "public_auvryx"
        self.body["agent"]["id"] = "company_guide"
        self.body["agent"]["systemPrompt"] = "Only explain Auvryx products."

    def test_guide_has_personality_but_no_tools(self):
        response = Mock()
        response.json.return_value = {"choices": [{"message": {"content": "I can explain invoices."}}]}
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test", "VOX_BOT_SERVICE_TOKEN": "test"}), \
                patch("app.main.http_client.post", new=AsyncMock(return_value=response)) as send:
            result = TestClient(app).post("/v1/reply", json=self.body, headers={"Authorization": "Bearer test"})
        self.assertEqual(result.status_code, 200)
        payload = send.call_args.kwargs["json"]
        self.assertNotIn("tools", payload)
        prompt = payload["messages"][0]["content"]
        self.assertIn("Only explain Auvryx products", prompt)
        self.assertIn("quick-witted", prompt)
        self.assertNotIn("AI receptionist", prompt)
        self.assertNotIn("[TOOL_RESULT]", prompt)

    def test_guide_never_uses_tenant_fallback(self):
        with patch.dict(os.environ, {"VOX_BOT_SERVICE_TOKEN": "test"}), \
                patch("app.main.model_reply", new=AsyncMock(return_value=None)), \
                patch("app.main.offline_reply") as offline:
            result = TestClient(app).post("/v1/reply", json=self.body, headers={"Authorization": "Bearer test"})
        self.assertEqual(result.status_code, 503)
        offline.assert_not_called()


class BotEngineTests(unittest.TestCase):
    def test_health_and_host_validation(self) -> None:
        client = TestClient(app)
        health = client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["version"], "1.2.0")
        self.assertEqual(health.json()["voice_pipeline"], "realtime-v1" if health.json()["realtime_calls"] else "bilingual-v2")
        self.assertIn("model_connected", health.json())
        self.assertIn("model_provider", health.json())
        self.assertIn("research_connected", health.json())
        self.assertIn("research_model", health.json())
        self.assertEqual(client.get("/health", headers={"host": "bad/host"}).status_code, 400)
        # Declared length only, so the limit is checked without allocating it.
        oversized = client.post(
            "/v1/reply",
            content=b"{}",
            headers={"content-length": str(MAX_BODY_BYTES + 1)},
        )
        self.assertEqual(oversized.status_code, 413)

    def test_language_locks_and_explicit_switches(self) -> None:
        self.assertEqual(choose_call_language("Makadii henyu", "auto"), "shona")
        self.assertEqual(choose_call_language("I need help", "auto"), "english")
        self.assertEqual(choose_call_language("taura chirungu", "shona"), "english")
        self.assertEqual(choose_call_language("hello", "shona"), "shona")

    def test_offline_reply_does_not_dump_entire_knowledge(self) -> None:
        self.assertEqual(offline_reply(request()), "Hello from Test")
        hours = offline_reply(request(content="What are your hours?"))
        self.assertIn("HOURS:", hours)
        self.assertNotIn("SERVICES:", hours)

    def test_production_auth_fails_closed(self) -> None:
        with patch.dict(os.environ, {"RAILWAY_ENVIRONMENT": "production", "VOX_BOT_SERVICE_TOKEN": ""}):
            with self.assertRaises(HTTPException) as context:
                authorize(None)
            self.assertEqual(context.exception.status_code, 503)

    def test_strategist_requires_model_key(self) -> None:
        client = TestClient(app)
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}, clear=False):
            response = client.post(
                "/v1/strategist",
                json={
                    "messages": [{"role": "user", "content": "How do I grow sales?"}],
                    "business_context": "A test repair company",
                },
            )
        self.assertEqual(response.status_code, 503)

    def test_strategist_answers_without_requiring_sources(self) -> None:
        """Advice grounded in the owner's own numbers needs no web citation."""
        client = TestClient(app)
        provider_response = Mock(status_code=200)
        provider_response.json.return_value = {
            "model": "test-model",
            "output": [{
                "type": "message",
                "content": [{
                    "type": "output_text",
                    "text": "Focus on repeat customers first.",
                    "annotations": [],
                }],
            }],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider_response)
        ) as post:
            response = client.post(
                "/v1/strategist",
                json={
                    "messages": [{"role": "user", "content": "How do I grow sales?"}],
                    "business_context": "A test repair company",
                    "financial_summary": "Revenue 100, expenses 60",
                },
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIn("repeat customers", body["reply"])
        self.assertEqual(body["sources"], [])
        # Web search stays off unless the caller opts in, keeping cost predictable.
        self.assertNotIn("tools", post.await_args.kwargs["json"])

    def test_strategist_enables_web_search_on_request(self) -> None:
        client = TestClient(app)
        provider_response = Mock(status_code=200)
        provider_response.json.return_value = {
            "model": "test-model",
            "output": [{
                "type": "message",
                "content": [{"type": "output_text", "text": "Market note.", "annotations": []}],
            }],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider_response)
        ) as post:
            client.post(
                "/v1/strategist",
                json={
                    "messages": [{"role": "user", "content": "What are competitors charging?"}],
                    "business_context": "A test repair company",
                    "allow_web_search": True,
                },
            )
        self.assertEqual(post.await_args.kwargs["json"]["tools"][0]["type"], "web_search")

    def test_extract_brief_requires_input(self) -> None:
        client = TestClient(app)
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False):
            response = client.post("/v1/extract-brief", json={})
        self.assertEqual(response.status_code, 400)

    def test_extract_brief_requires_model_key(self) -> None:
        client = TestClient(app)
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}, clear=False):
            response = client.post("/v1/extract-brief", json={"text": "We fix cars."})
        self.assertEqual(response.status_code, 503)

    def test_extract_brief_drops_unanswered_fields(self) -> None:
        """A document that answers little must not be padded with guesses."""
        client = TestClient(app)
        provider = Mock(status_code=200)
        provider.json.return_value = {
            "model": "test-model",
            "output": [{
                "type": "message",
                "content": [{
                    "type": "output_text",
                    "text": '{"businessName":"Moyo Auto","industry":"Repairs",'
                            '"oneLiner":"","customers":"   ","services":"Full service $80",'
                            '"unknownKey":"ignored"}',
                    "annotations": [],
                }],
            }],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ):
            response = client.post("/v1/extract-brief", json={"text": "Moyo Auto, repairs."})
        self.assertEqual(response.status_code, 200)
        fields = response.json()["fields"]
        self.assertEqual(fields["businessName"], "Moyo Auto")
        self.assertEqual(fields["services"], "Full service $80")
        # Empty and whitespace answers are omitted so the form shows them as
        # still needing the client, and unknown keys never pass through.
        self.assertNotIn("oneLiner", fields)
        self.assertNotIn("customers", fields)
        self.assertNotIn("unknownKey", fields)

    def test_extract_brief_sends_pdf_as_file_input(self) -> None:
        client = TestClient(app)
        provider = Mock(status_code=200)
        provider.json.return_value = {
            "model": "test-model",
            "output": [{"type": "message", "content": [
                {"type": "output_text", "text": '{"businessName":"X"}', "annotations": []}]}],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            client.post("/v1/extract-brief", json={
                "filename": "profile.pdf",
                "mime_type": "application/pdf",
                "file_base64": "JVBERi0xLjQK",
            })
        content = post.await_args.kwargs["json"]["input"][0]["content"]
        kinds = [c["type"] for c in content]
        self.assertIn("input_file", kinds)
        self.assertTrue(content[1]["file_data"].startswith("data:application/pdf;base64,"))

    def test_extract_brief_sends_image_as_image_input(self) -> None:
        client = TestClient(app)
        provider = Mock(status_code=200)
        provider.json.return_value = {
            "model": "test-model",
            "output": [{"type": "message", "content": [
                {"type": "output_text", "text": '{"businessName":"X"}', "annotations": []}]}],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            client.post("/v1/extract-brief", json={
                "filename": "flyer.png", "mime_type": "image/png", "file_base64": "iVBORw0KGgo=",
            })
        content = post.await_args.kwargs["json"]["input"][0]["content"]
        self.assertIn("input_image", [c["type"] for c in content])

    def test_extract_brief_rejects_non_json_reply(self) -> None:
        client = TestClient(app)
        provider = Mock(status_code=200)
        provider.json.return_value = {
            "model": "test-model",
            "output": [{"type": "message", "content": [
                {"type": "output_text", "text": "I could not read that.", "annotations": []}]}],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ):
            response = client.post("/v1/extract-brief", json={"text": "hello"})
        self.assertEqual(response.status_code, 502)

    def test_business_analysis_requires_model_key(self) -> None:
        client = TestClient(app)
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}, clear=False):
            response = client.post(
                "/v1/business-analysis",
                json={
                    "kind": "swot",
                    "business_context": "A test repair company",
                    "query": "Assess current local growth opportunities",
                    "financial_summary": "No records yet",
                },
            )
        self.assertEqual(response.status_code, 503)

    def test_business_analysis_requires_verifiable_sources(self) -> None:
        client = TestClient(app)
        provider_response = Mock(status_code=200)
        provider_response.json.return_value = {
            "model": "test-model",
            "output": [{
                "type": "message",
                "content": [{"type": "output_text", "text": "A report", "annotations": []}],
            }],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider_response)
        ):
            response = client.post(
                "/v1/business-analysis",
                json={
                    "kind": "sales_research",
                    "business_context": "A test repair company",
                    "query": "Research current local growth opportunities",
                    "financial_summary": "No records yet",
                },
            )
        self.assertEqual(response.status_code, 502)
        self.assertIn("no verifiable sources", response.json()["detail"])

    def test_business_analysis_returns_cited_report(self) -> None:
        client = TestClient(app)
        provider_response = Mock(status_code=200)
        provider_response.json.return_value = {
            "model": "test-model",
            "output": [{
                "type": "message",
                "content": [{
                    "type": "output_text",
                    "text": "Current evidence supports the opportunity.",
                    "annotations": [{
                        "type": "url_citation",
                        "title": "Market source",
                        "url": "https://example.com/market",
                    }],
                }],
            }],
        }
        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider_response)
        ):
            response = client.post(
                "/v1/business-analysis",
                json={
                    "kind": "swot",
                    "business_context": "A test repair company",
                    "query": "Assess current local growth opportunities",
                    "financial_summary": "No records yet",
                },
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["sources"][0]["url"], "https://example.com/market")

    def test_stream_token_is_scoped_and_expires(self) -> None:
        params = {
            "callSid": "CA1", "workspaceId": "ws", "agentId": "ag",
            "expires": str(int(time.time()) + 60),
        }
        with patch.dict(os.environ, {"VOX_BOT_SERVICE_TOKEN": "secret"}):
            import hashlib, hmac
            payload = ".".join([params["callSid"], params["workspaceId"], params["agentId"], params["expires"]])
            params["token"] = hmac.new(b"secret", payload.encode(), hashlib.sha256).hexdigest()
            self.assertTrue(stream_token_valid(params))
            self.assertFalse(stream_token_valid({**params, "agentId": "other"}))



class AssistantEndpointTests(unittest.TestCase):
    """The dashboard Business AI: the website supplies the tools."""

    tools = [{
        "name": "invoices",
        "description": "List invoices",
        "parameters": {"type": "object", "properties": {}},
    }]

    def call(self, provider_message: dict, tools=None):
        provider = Mock(status_code=200, text="")
        provider.json.return_value = {"choices": [{"message": provider_message}]}
        client = TestClient(app)
        env = {"OPENAI_API_KEY": "test-key", "AI_GATEWAY_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": ""}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            response = client.post("/v1/assistant", json={
                "system": "You are the business AI.",
                "messages": [{"role": "user", "content": "Any unpaid invoices?"}],
                "tools": self.tools if tools is None else tools,
                "voice": True,
            })
        return response, post

    def test_returns_a_plain_reply(self) -> None:
        response, post = self.call({"content": "All invoices are paid."})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["reply"], "All invoices are paid.")
        self.assertIsNone(response.json()["action"])
        sent = post.call_args.kwargs["json"]
        self.assertEqual(sent["tools"][0]["function"]["name"], "invoices")
        self.assertEqual(sent["max_tokens"], 800)

    def test_returns_a_supplied_tool_call(self) -> None:
        response, _ = self.call({"content": None, "tool_calls": [
            {"function": {"name": "invoices", "arguments": "{\"status\": \"sent\"}"}}
        ]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["action"], {"name": "invoices", "arguments": {"status": "sent"}})

    def test_ignores_tools_it_was_not_given(self) -> None:
        response, _ = self.call({"content": "Here you go.", "tool_calls": [
            {"function": {"name": "delete_everything", "arguments": "{}"}}
        ]})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["action"])

    def test_requires_a_provider_key(self) -> None:
        client = TestClient(app)
        env = {"OPENAI_API_KEY": "", "AI_GATEWAY_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": ""}
        with patch.dict(os.environ, env, clear=False):
            response = client.post("/v1/assistant", json={
                "system": "x", "messages": [{"role": "user", "content": "hi"}],
            })
        self.assertEqual(response.status_code, 503)


class AssistantDepthAndSearchTests(unittest.TestCase):
    def test_deep_turns_use_the_deep_model(self) -> None:
        provider = Mock(status_code=200, text="")
        provider.json.return_value = {"choices": [{"message": {"content": "Thought it through."}}]}
        env = {
            "OPENAI_API_KEY": "test-key", "AI_GATEWAY_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": "",
            "VOX_ASSISTANT_MODEL": "fast-model", "VOX_ASSISTANT_DEEP_MODEL": "deep-model",
        }
        body = {"system": "x", "messages": [{"role": "user", "content": "hi"}]}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            TestClient(app).post("/v1/assistant", json=body)
            self.assertEqual(post.call_args.kwargs["json"]["model"], "fast-model")
            TestClient(app).post("/v1/assistant", json={**body, "depth": "deep"})
            self.assertEqual(post.call_args.kwargs["json"]["model"], "deep-model")

    def test_listen_token_is_a_realtime_scribe_token(self) -> None:
        provider = Mock(status_code=200, text="")
        provider.json.return_value = {"token": "sutkn_abc"}
        provider.raise_for_status = Mock()
        env = {"ELEVENLABS_API_KEY": "el-key", "VOX_BOT_SERVICE_TOKEN": ""}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            response = TestClient(app).post("/v1/voice/listen-token")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"token": "sutkn_abc"})
        self.assertTrue(post.call_args.args[0].endswith("/single-use-token/realtime_scribe"))

    def test_thinking_models_get_their_own_settings(self) -> None:
        provider = Mock(status_code=200, text="")
        provider.json.return_value = {"choices": [{"message": {"content": "Done."}}]}
        env = {
            "OPENAI_API_KEY": "test-key", "AI_GATEWAY_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": "",
            "VOX_ASSISTANT_MODEL": "gpt-4.1", "VOX_ASSISTANT_DEEP_MODEL": "gpt-5.4",
        }
        body = {"system": "x", "messages": [{"role": "user", "content": "hi"}], "voice": True}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            TestClient(app).post("/v1/assistant", json={**body, "depth": "deep"})
            sent = post.call_args.kwargs["json"]
            self.assertNotIn("temperature", sent)
            self.assertNotIn("max_tokens", sent)
            self.assertEqual(sent["reasoning_effort"], "medium")
            TestClient(app).post("/v1/assistant", json=body)
            sent = post.call_args.kwargs["json"]
            self.assertIn("temperature", sent)
            self.assertEqual(sent["max_tokens"], 800)

    def test_web_search_returns_an_answer_with_sources(self) -> None:
        provider = Mock(status_code=200, text="")
        provider.json.return_value = {"model": "gpt-5.4-mini", "output": [{"type": "message", "content": [{
            "type": "output_text", "text": "Gold is up 2% this week.",
            "annotations": [{"type": "url_citation", "url": "https://example.com/gold", "title": "Gold"}],
        }]}]}
        env = {"OPENAI_API_KEY": "test-key", "VOX_BOT_SERVICE_TOKEN": "", "VOX_SEARCH_MODEL": ""}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.post", new=AsyncMock(return_value=provider)
        ) as post:
            response = TestClient(app).post("/v1/web-search", json={"query": "gold price this week"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Gold is up 2% this week.")
        self.assertEqual(response.json()["sources"][0]["url"], "https://example.com/gold")
        sent = post.call_args.kwargs["json"]
        self.assertEqual(sent["tools"][0]["type"], "web_search")
        self.assertEqual(sent["reasoning"], {"effort": "low"})


class FakeStream:
    """Stands in for httpx's streamed provider response."""

    def __init__(self, lines, status_code=200):
        self.lines = lines
        self.status_code = status_code

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def aread(self):
        return b"error"

    async def aiter_lines(self):
        for line in self.lines:
            yield line


class AssistantStreamTests(unittest.TestCase):
    def stream(self, lines, tools=None):
        import json as _json
        client = TestClient(app)
        env = {"OPENAI_API_KEY": "test-key", "AI_GATEWAY_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": ""}
        with patch.dict(os.environ, env, clear=False), patch(
            "app.main.http_client.stream", new=Mock(return_value=FakeStream(lines))
        ):
            response = client.post("/v1/assistant/stream", json={
                "system": "You are the business AI.",
                "messages": [{"role": "user", "content": "Hi"}],
                "tools": tools or [
                    {"name": "invoices", "description": "x", "parameters": {"type": "object", "properties": {}}},
                    {"name": "cashbook", "description": "x", "parameters": {"type": "object", "properties": {}}},
                ],
            })
        return response, [_json.loads(line) for line in response.text.splitlines() if line]

    def test_streams_text_as_it_arrives(self) -> None:
        response, events = self.stream([
            'data: {"choices":[{"delta":{"content":"Good "}}]}',
            'data: {"choices":[{"delta":{"content":"morning."}}]}',
            "data: [DONE]",
        ])
        self.assertEqual(response.status_code, 200)
        self.assertEqual([e["delta"] for e in events if e["type"] == "text"], ["Good ", "morning."])
        self.assertEqual(events[-1]["type"], "done")

    def test_collects_parallel_tool_calls_and_drops_unknown_ones(self) -> None:
        _, events = self.stream([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"invoices","arguments":"{\\"sta"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"tus\\": \\"sent\\"}"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"function":{"name":"cashbook","arguments":"{}"}}]}}]}',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":2,"function":{"name":"wipe_database","arguments":"{}"}}]}}]}',
            "data: [DONE]",
        ])
        actions = next(e for e in events if e["type"] == "actions")["actions"]
        self.assertEqual(actions, [
            {"name": "invoices", "arguments": {"status": "sent"}},
            {"name": "cashbook", "arguments": {}},
        ])


class VoiceTokenTests(unittest.TestCase):
    def test_returns_single_use_token_and_voice(self) -> None:
        client = TestClient(app)
        provider = Mock()
        provider.raise_for_status = Mock()
        provider.json = Mock(return_value={"token": "sutkn_abc"})
        post = AsyncMock(return_value=provider)
        env = {"ELEVENLABS_API_KEY": "el-key", "VOX_BOT_SERVICE_TOKEN": "", "ELEVENLABS_ASSISTANT_VOICE_ID": "voice123"}
        with patch.dict(os.environ, env, clear=False), patch("app.main.http_client.post", new=post):
            response = client.post("/v1/voice/token")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["token"], "sutkn_abc")
        self.assertEqual(response.json()["voiceId"], "voice123")
        self.assertIn("/v1/single-use-token/tts_websocket", post.call_args.args[0])
        self.assertEqual(post.call_args.kwargs["headers"], {"xi-api-key": "el-key"})

    def test_default_voices_jessica_for_clients_charlie_for_admin(self) -> None:
        client = TestClient(app)
        provider = Mock()
        provider.raise_for_status = Mock()
        provider.json = Mock(return_value={"token": "sutkn_abc"})
        env = {"ELEVENLABS_API_KEY": "el-key", "VOX_BOT_SERVICE_TOKEN": "",
               "ELEVENLABS_ASSISTANT_VOICE_ID": "", "ELEVENLABS_ADMIN_VOICE_ID": ""}
        with patch.dict(os.environ, env, clear=False), patch("app.main.http_client.post", new=AsyncMock(return_value=provider)):
            clients = client.post("/v1/voice/token").json()["voiceId"]
            admin = client.post("/v1/voice/token?mode=admin").json()["voiceId"]
        self.assertEqual(clients, "cgSgspJ2msm6clMCkdW9")
        self.assertEqual(admin, "IKne3meq5aSn9XLyUdCD")

    def test_reports_missing_voice_key(self) -> None:
        client = TestClient(app)
        with patch.dict(os.environ, {"ELEVENLABS_API_KEY": "", "VOX_BOT_SERVICE_TOKEN": ""}, clear=False):
            response = client.post("/v1/voice/token")
        self.assertEqual(response.status_code, 503)


class VoiceListTests(unittest.TestCase):
    def test_lists_account_voices_with_labels(self) -> None:
        import app.main as main
        main._voices_cache.update(at=0.0, voices=[])
        client = TestClient(app)
        provider = Mock()
        provider.raise_for_status = Mock()
        provider.json = Mock(return_value={"voices": [
            {"voice_id": "abc", "name": "George", "preview_url": "https://x/p.mp3",
             "labels": {"gender": "Male", "accent": "British", "description": "warm"}},
        ]})
        env = {"ELEVENLABS_API_KEY": "el-key", "VOX_BOT_SERVICE_TOKEN": ""}
        with patch.dict(os.environ, env, clear=False), patch("app.main.http_client.get", new=AsyncMock(return_value=provider)):
            response = client.get("/v1/voices")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["voices"][0], {
            "id": "abc", "name": "George", "gender": "male", "accent": "British",
            "description": "warm", "previewUrl": "https://x/p.mp3",
        })

if __name__ == "__main__":
    unittest.main()
