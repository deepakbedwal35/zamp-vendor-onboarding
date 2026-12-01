# backend/api/src/http

Express HTTP transport layer: app setup, middleware, routes, and controllers.
Key file: `app.js` (`createApp`).
Business workflows (`services/`) and SQL queries (`repositories/`) do NOT belong here.
Receives HTTP requests from `frontend/` and delegates to `services/`.
