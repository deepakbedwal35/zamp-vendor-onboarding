# backend/api/src/http/routes

URL-to-controller mappings and role-guard wiring only.
Key files: `auth.js`, `applications.js`, `review.js`, `admin.js`.
Request parsing, business logic, and SQL do NOT belong here.
Mounted by `http/app.js` and calls `http/controllers/`.
