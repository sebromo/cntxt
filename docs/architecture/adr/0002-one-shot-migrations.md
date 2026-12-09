# ADR 0002: Run Database Migrations as a One-Shot Compose Task

## Status

Accepted.

## Context

Schema migrations must run deterministically, be serialized across deployment
attempts, and finish before API replicas start. Making the API account the
database owner allows both application queries and DDL migrations to use one
connection URL without granting a separate migration credential.

## Decision

Compose runs Better Auth and application migrations in a dedicated one-shot
`migrate` service. Better Auth schema migrations run first, followed by
application SQL migrations that reference the account table. The service
creates the `cntxt` schema before Better Auth runs. API startup depends on
successful completion. The migration service and the long-running API receive
the same `DATABASE_URL`.
Both migration mechanisms use a PostgreSQL advisory lock; versioned SQL
migrations retain their existing history, checksums, ordering, and ledger.

The API does not run schema migrations on HTTP requests or during its own
startup. Source-development commands run migrations explicitly against the
same `DATABASE_URL`.

## Consequences

A migration failure blocks application startup, and deployment logs identify
the failed migration task. The single database account owns the CNTXT
database/schema. Existing SQL migrations remain unchanged.
