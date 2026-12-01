# backend/api/src/views

Response mappers for merchant-safe and reviewer run views (enforcing D6 fraud masking).
Key file: `views.js` (`merchantRunView`, `reviewerRunView`, `merchantState`, `maskForm`).
SQL queries and route handlers do NOT belong here.
Used by `services/applications.js` and `services/review.js`.
