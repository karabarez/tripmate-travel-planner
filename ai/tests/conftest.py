import os

# Tests never read ai/.env: a developer's own model settings mustn't change test results.
os.environ["TRIPMATE_ENV_FILE"] = "off"
for key in ("TRIPMATE_LLM", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OLLAMA_MODEL", "LLM_BASE_URL", "LLM_MODEL"):
    os.environ.pop(key, None)
