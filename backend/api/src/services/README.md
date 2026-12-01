# backend/api/src/services

Business workflows and transaction orchestration for API endpoints.
Key files: `applications.js`, `review.js`, `auth.js`, `admin.js`, `samples.js`.
Express `req`/`res` objects and raw SQL strings do NOT belong here.
Called by `http/controllers/`; calls `repositories/`, `storage/`, `jobs/`, and `views/`.
