"""Optional language-model calls. Everything that uses this has a non-AI fallback, so the app
works with no model at all; with one, itineraries get hand-picked places and tips, and document
answers are written in full sentences.

Three kinds of provider, chosen with TRIPMATE_LLM:

  claude   Anthropic's API (paid).               ANTHROPIC_API_KEY, or `ant auth login`
  ollama   a model on your own computer (free).  OLLAMA_MODEL, e.g. qwen3:8b   (OLLAMA_URL, default http://127.0.0.1:11434)
  openai   any OpenAI-compatible API, including free tiers such as Groq or Google Gemini.
           LLM_BASE_URL, LLM_API_KEY, LLM_MODEL
  off      no model: rules-based planner and extractive answers (tests use this)
  auto     (default) the first one that is configured, in the order above

LLM_TIMEOUT sets how many seconds to wait for a reply (default 60; 300 for ollama, since
models on a laptop without a graphics card are slow).

Settings can go in ai/.env (KEY=value lines); real environment variables win over the file.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

import httpx


def _load_env_file() -> None:
    path = Path(__file__).resolve().parent.parent / ".env"
    if os.getenv("TRIPMATE_ENV_FILE") == "off" or not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env_file()

CLAUDE_MODEL = os.getenv("TRIPMATE_LLM_MODEL", "claude-opus-5-5")
MODEL = CLAUDE_MODEL          # kept for older imports


def provider() -> str | None:
    """Which provider to use right now, or None for 'no model'."""
    choice = os.getenv("TRIPMATE_LLM", "auto").strip().lower()
    claude_ok = bool(os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"))
    ollama_ok = bool(os.getenv("OLLAMA_MODEL"))
    openai_ok = bool(os.getenv("LLM_BASE_URL") and os.getenv("LLM_MODEL"))
    if choice == "off":
        return None
    if choice in ("claude", "on"):        # "on": Claude via `ant auth login`, no key in the environment
        return "claude"
    if choice == "ollama":
        return "ollama" if ollama_ok else None
    if choice == "openai":
        return "openai" if openai_ok else None
    if claude_ok:
        return "claude"
    if ollama_ok:
        return "ollama"
    if openai_ok:
        return "openai"
    return None


def enabled() -> bool:
    return provider() is not None


def label() -> str | None:
    """Short name shown to users, e.g. 'Claude' or 'qwen3:8b (on this computer)'."""
    p = provider()
    if p == "claude":
        return "Claude"
    if p == "ollama":
        return f"{os.getenv('OLLAMA_MODEL')} (on this computer)"
    if p == "openai":
        return os.getenv("LLM_MODEL")
    return None


def is_local() -> bool:
    """Small local models are slow on long prompts: callers send them less text."""
    return provider() == "ollama"


def _timeout() -> float:
    try:
        return float(os.getenv("LLM_TIMEOUT") or (300 if is_local() else 60))
    except ValueError:
        return 60.0


def _strip_fences(text: str) -> str:
    """Some models wrap JSON in ```json fences even when asked not to."""
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    return (m.group(1) if m else text).strip()


def _parse(text: str) -> dict | None:
    try:
        out = json.loads(_strip_fences(text))
    except ValueError:
        return None
    return out if isinstance(out, dict) else None


# ---- Claude -------------------------------------------------------------------------------

def _client():
    import anthropic
    return anthropic.Anthropic()


def _claude(system: str, user: str, schema: dict | None, max_tokens: int, effort: str) -> str | None:
    import anthropic
    output_config: dict = {"effort": effort}
    if schema is not None:
        output_config["format"] = {"type": "json_schema", "schema": schema}
    try:
        resp = _client().beta.messages.create(
            model=CLAUDE_MODEL,
            max_tokens=max_tokens,
            output_config=output_config,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=system,
            messages=[{"role": "user", "content": user}],
        )
    except anthropic.APIConnectionError as e:
        print(f"Claude unreachable, using the built-in fallback: {e}")
        return None
    except anthropic.RateLimitError:
        print("Claude rate-limited, using the built-in fallback")
        return None
    except anthropic.APIStatusError as e:
        print(f"Claude error {e.status_code}, using the built-in fallback: {e.message}")
        return None
    if resp.stop_reason in ("refusal", "max_tokens"):
        print(f"Claude stopped ({resp.stop_reason}), using the built-in fallback")
        return None
    return "".join(b.text for b in resp.content if b.type == "text").strip() or None


# ---- Ollama (free, runs on this computer) ---------------------------------------------------

def _ollama(system: str, user: str, schema: dict | None, max_tokens: int) -> str | None:
    url = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
    body = {
        "model": os.getenv("OLLAMA_MODEL"),
        "stream": False,
        "think": False,                       # thinking models (qwen3) answer much faster without it
        "options": {"temperature": 0.3, "num_ctx": 8192, "num_predict": max_tokens},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    if schema is not None:
        body["format"] = schema               # Ollama constrains the reply to this JSON schema
    try:
        r = httpx.post(f"{url}/api/chat", json=body, timeout=_timeout())
        data = r.json()
    except (httpx.HTTPError, ValueError) as e:
        print(f"Ollama unreachable at {url}, using the built-in fallback: {type(e).__name__} {e}")
        return None
    if r.status_code != 200 or "message" not in data:
        print(f"Ollama error {r.status_code}, using the built-in fallback: {data.get('error')}")
        return None
    if data.get("done_reason") == "length":
        print("Ollama reply was cut off, using the built-in fallback")
        return None
    return (data["message"].get("content") or "").strip() or None


# ---- Any OpenAI-compatible API (Groq, Google Gemini, OpenRouter, LM Studio...) --------------

def _openai(system: str, user: str, schema: dict | None, max_tokens: int) -> str | None:
    base = os.getenv("LLM_BASE_URL", "").rstrip("/")
    headers = {"Authorization": f"Bearer {os.getenv('LLM_API_KEY')}"} if os.getenv("LLM_API_KEY") else {}
    body: dict = {
        "model": os.getenv("LLM_MODEL"),
        "max_tokens": max_tokens,
        "temperature": 0.3,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    if schema is not None:
        body["response_format"] = {"type": "json_schema",
                                   "json_schema": {"name": "reply", "schema": schema, "strict": True}}

    def send(b: dict) -> httpx.Response:
        return httpx.post(f"{base}/chat/completions", json=b, headers=headers, timeout=_timeout())

    try:
        r = send(body)
        if r.status_code == 400 and schema is not None:
            # Not every provider or model supports JSON schemas: ask for plain JSON instead,
            # with the schema in the instructions. The caller still checks every field.
            body["response_format"] = {"type": "json_object"}
            body["messages"][0]["content"] = (system + "\n\nReply with only a JSON object matching this JSON schema:\n"
                                              + json.dumps(schema))
            r = send(body)
        data = r.json()
    except (httpx.HTTPError, ValueError) as e:
        print(f"{base} unreachable, using the built-in fallback: {type(e).__name__} {e}")
        return None
    if r.status_code != 200 or not isinstance(data, dict) or not data.get("choices"):
        err = data.get("error") if isinstance(data, dict) else None
        msg = err.get("message") if isinstance(err, dict) else err
        print(f"LLM error {r.status_code} from {base}, using the built-in fallback: {str(msg)[:200]}")
        return None
    choice = data["choices"][0]
    if choice.get("finish_reason") in ("length", "content_filter"):
        print(f"LLM stopped ({choice['finish_reason']}), using the built-in fallback")
        return None
    return ((choice.get("message") or {}).get("content") or "").strip() or None


# ---- What the rest of the app calls -------------------------------------------------------------

def call_text(system: str, user: str, *, max_tokens: int = 2000, effort: str = "low") -> str | None:
    """A plain-text reply, or None on any failure so the caller can fall back."""
    p = provider()
    if p == "claude":
        return _claude(system, user, None, max_tokens, effort)
    if p == "ollama":
        return _ollama(system, user, None, min(max_tokens, 600))
    if p == "openai":
        return _openai(system, user, None, max_tokens)
    return None


def call_json(system: str, user: str, schema: dict, *, max_tokens: int = 8000, effort: str = "low") -> dict | None:
    """A reply that must match `schema`, parsed. None on any failure so the caller can fall back.
    The caller must still check the contents: not every provider enforces the schema."""
    p = provider()
    if p == "claude":
        text = _claude(system, user, schema, max_tokens, effort)
    elif p == "ollama":
        text = _ollama(system, user, schema, min(max_tokens, 2500))
    elif p == "openai":
        text = _openai(system, user, schema, min(max_tokens, 4000))
    else:
        return None
    return _parse(text) if text else None
