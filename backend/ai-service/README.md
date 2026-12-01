# backend/ai-service

FastAPI AI service for PDF text extraction, hidden-text detection, name judgment, and message drafting.
Key files: `pyproject.toml`, `Dockerfile`, and `app/main.py`.
Database access and final approval/rejection decisions do NOT belong here.
Called over HTTP by `backend/api/src/clients/ai.js`.
