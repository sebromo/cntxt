# Architecture Overview

CNTXT is a TypeScript modular monolith: one React/Vite web application, one
Express/Node API, one PostgreSQL database, and a shared contracts package. It
does not require a queue, cache, or distributed services.

```text
Browser
  │ same-origin requests
  ▼
Nginx web ── /api/* ──► Express API ──► backend workflows ──► PostgreSQL
                             │                │
                             └─ Better Auth   └─ SQL repositories/migrations
Shared contracts and validation are consumed by web and backend.

One-shot Compose migrator ── schema changes ──► PostgreSQL
```

The API owns HTTP lifecycle, authentication integration, configuration,
logging, request limits, CSV upload handling, and response translation. The
backend currently owns Fetch routing, academic workflows, PostgreSQL access,
and versioned SQL migrations. That concentration is legacy structure to be
split incrementally; it is not presented as a completed clean-layer design.

PostgreSQL is the source of truth. It stores CNTXT objects in the `cntxt`
schema. Runtime and migration credentials are separate; the one-shot `migrate`
service applies both application and Better Auth migrations before API
startup. The API receives only the runtime URL. The local Compose mode owns a
persistent PostgreSQL service; the external mode connects to an operator-owned
PostgreSQL instance.

Academic imports remain staged and auditable: upload and preview do not mutate
canonical records, application is explicitly confirmed and transactional,
omitted enrollments are retained, and only explicit cancellation records
deactivate an enrollment. Teacher identity linking remains explicit and
server-authorized. See [module boundaries](module-boundaries.md) and the
[architecture review](architecture-review.md) for implemented and outstanding
boundaries.
