# backend/ai-service/app

FastAPI application package: routes, config, schemas, token auth, detectors, prompts, and providers.
Key files: `main.py`, `config.py`, `schemas.py`, `security.py`.
Database clients and deterministic business rules do NOT belong here.
Serves HTTP endpoints consumed by `backend/api`.
