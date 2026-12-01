# backend

Contains the backend services and shared domain rules: `api/`, `rules/`, and `ai-service/`.
Key packages: Express API + queue worker (`api/`), pure rules (`rules/`), and FastAPI AI service (`ai-service/`).
Frontend React code and UI components do NOT belong here.
Connects to PostgreSQL, the AI service over HTTP, and serves the built `frontend/` bundle in production.
