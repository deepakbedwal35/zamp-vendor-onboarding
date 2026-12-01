# frontend/src/context

Route-level auth guards and role-based home redirection.
Key file: `auth.jsx` (`RequireRole`, `RoleHome`).
UI primitives and raw `fetch()` calls do NOT belong here.
Used by `App.jsx`; consumes `hooks/useMe.js` and `components/Layout.jsx`.
