"""Choosing a model provider, and the free providers' requests, with httpx faked (no network)."""
import json

import httpx

from app import llm, research


class _R:
    def __init__(self, status, data): self.status_code, self._data = status, data
    def json(self): return self._data


def _clear(monkeypatch):
    for k in ("TRIPMATE_LLM", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OLLAMA_MODEL", "LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY"):
        monkeypatch.delenv(k, raising=False)


def test_provider_choice(monkeypatch):
    _clear(monkeypatch)
    assert llm.provider() is None and llm.label() is None
    monkeypatch.setenv("LLM_BASE_URL", "https://api.example.com/v1")
    monkeypatch.setenv("LLM_MODEL", "free-model")
    assert llm.provider() == "openai" and llm.label() == "free-model"
    monkeypatch.setenv("OLLAMA_MODEL", "qwen3:8b")
    assert llm.provider() == "ollama" and llm.is_local() and "qwen3:8b" in llm.label()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert llm.provider() == "claude"                  # auto: first configured, Claude first
    monkeypatch.setenv("TRIPMATE_LLM", "openai")
    assert llm.provider() == "openai"                  # an explicit choice wins
    monkeypatch.setenv("TRIPMATE_LLM", "off")
    assert llm.provider() is None and llm.call_json("s", "u", {}) is None
    monkeypatch.setenv("TRIPMATE_LLM", "ollama")
    monkeypatch.delenv("OLLAMA_MODEL")
    assert llm.provider() is None                      # chosen but not set up: no model


def test_ollama_request_and_replies(monkeypatch):
    _clear(monkeypatch)
    monkeypatch.setenv("OLLAMA_MODEL", "qwen3:8b")
    sent = {}

    def post(url, json=None, timeout=None, **kw):
        sent.update(url=url, body=json, timeout=timeout)
        return _R(200, {"message": {"content": '{"a": 1}'}, "done_reason": "stop"})
    monkeypatch.setattr(httpx, "post", post)
    schema = {"type": "object"}
    assert llm.call_json("sys", "hi", schema) == {"a": 1}
    assert sent["url"].endswith("/api/chat") and sent["body"]["format"] == schema
    assert sent["body"]["think"] is False and sent["body"]["stream"] is False
    assert sent["timeout"] == 300                       # local models get longer
    monkeypatch.setattr(httpx, "post", lambda *a, **k: _R(200, {"message": {"content": '{"a"'}, "done_reason": "length"}))
    assert llm.call_json("s", "u", schema) is None     # cut off
    monkeypatch.setattr(httpx, "post", lambda *a, **k: _R(404, {"error": "model not found"}))
    assert llm.call_json("s", "u", schema) is None

    def down(*a, **k):
        raise httpx.ConnectError("refused")
    monkeypatch.setattr(httpx, "post", down)
    assert llm.call_text("s", "u") is None             # Ollama not running: fall back, don't crash


def test_openai_compatible_falls_back_to_plain_json(monkeypatch):
    _clear(monkeypatch)
    monkeypatch.setenv("LLM_BASE_URL", "https://api.example.com/v1/")
    monkeypatch.setenv("LLM_MODEL", "free-model")
    monkeypatch.setenv("LLM_API_KEY", "k")
    calls = []

    def post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "body": __import__("copy").deepcopy(json), "headers": headers})
        if json["response_format"]["type"] == "json_schema":
            return _R(400, {"error": {"message": "response_format json_schema not supported"}})
        return _R(200, {"choices": [{"finish_reason": "stop", "message": {"content": '```json\n{"b": 2}\n```'}}]})
    monkeypatch.setattr(httpx, "post", post)
    assert llm.call_json("sys", "hi", {"type": "object"}) == {"b": 2}   # fences stripped
    assert calls[0]["url"] == "https://api.example.com/v1/chat/completions"
    assert calls[0]["headers"] == {"Authorization": "Bearer k"}
    assert calls[1]["body"]["response_format"] == {"type": "json_object"}
    assert "JSON schema" in calls[1]["body"]["messages"][0]["content"]
    monkeypatch.setattr(httpx, "post", lambda *a, **k: _R(429, {"error": {"message": "rate limit"}}))
    assert llm.call_text("s", "u") is None
    monkeypatch.setattr(httpx, "post", lambda *a, **k: _R(200, {"choices": [{"finish_reason": "length", "message": {"content": "x"}}]}))
    assert llm.call_text("s", "u") is None


def test_local_models_get_a_shorter_list(monkeypatch):
    _clear(monkeypatch)
    monkeypatch.setenv("OLLAMA_MODEL", "qwen3:8b")
    seen = {}

    def fake(system, user, schema, **kw):
        seen["ids"] = schema["properties"]["picks"]["items"]["properties"]["id"]["enum"]
        return None
    monkeypatch.setattr(research.llm, "call_json", fake)
    cands = [{"name": f"P{i}", "category": "fort", "indoor": False, "fame": 1, "score": 100 - i, "content": "x" * 400} for i in range(60)]
    research._llm_curate({"name": "Jaipur", "country": "India"}, 2, "balanced", set(), "", cands, 8)
    assert len(seen["ids"]) == 24
    monkeypatch.delenv("OLLAMA_MODEL")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    research._llm_curate({"name": "Jaipur", "country": "India"}, 2, "balanced", set(), "", cands, 8)
    assert len(seen["ids"]) == 45


def test_env_file_is_read_but_real_env_wins(monkeypatch, tmp_path):
    env = tmp_path / ".env"
    env.write_text('# comment\nOLLAMA_MODEL="from-file"\nLLM_MODEL=file-model\n', encoding="utf-8")
    monkeypatch.setattr(llm, "__file__", str(tmp_path / "app" / "llm.py"))
    monkeypatch.delenv("TRIPMATE_ENV_FILE", raising=False)
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    monkeypatch.setenv("LLM_MODEL", "real-env")
    llm._load_env_file()
    import os
    assert os.environ["OLLAMA_MODEL"] == "from-file" and os.environ["LLM_MODEL"] == "real-env"
    monkeypatch.delenv("OLLAMA_MODEL")
