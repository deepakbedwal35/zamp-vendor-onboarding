# backend/ai-service/app/providers

LLM provider adapters (Groq, Gemini, fallback wrapper, and offline mock provider).
Key files: `base.py`, `groq_provider.py`, `gemini_provider.py`, `fallback.py`, `mock.py`.
PDF parsing and FastAPI route definitions do NOT belong here.
Used by `app/main.py` and `eval/run.py`.
