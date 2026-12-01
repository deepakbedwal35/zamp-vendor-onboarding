# backend/api/src/clients

Outbound HTTP clients for external/internal services.
Key file: `ai.js` (`HttpAiClient`, Zod response validation, `AiUnavailableError`).
Database queries, Express handlers, and business decisions do NOT belong here.
Connects `pipeline/stages/` to `backend/ai-service`.
