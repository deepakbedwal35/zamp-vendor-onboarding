# backend/api/src/http/middleware

Express middleware for JWT session cookies, role guards, and error handling.
Key files: `auth.js` (`readSession`, `requireRole`) and `error.js` (`HttpError`, `parse`, `errorHandler`).
Route definitions and database queries do NOT belong here.
Used by `http/app.js`, `http/routes/`, and `http/controllers/`.
