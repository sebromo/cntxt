# ADR 0002: Run Database Migrations as a One-Shot Compose Task

## Status

Accepted.

## Context

The runtime database role is intentionally restricted to DML. Running schema
migrations in the API process requires the migrator credential to be supplied
to that container, even if the process later unsets it.

## Decision

Compose runs application and Better Auth migrations in a dedicated one-shot
`migrate` service. API startup depends on successful completion. The migration
service receives `MIGRATION_DATABASE_URL`; the long-running API and
administrator provisioning tools use only `DATABASE_URL`.

The application SQL migration ledger, checksums, ordering, advisory lock, and
existing SQL files are retained. The API source-development commands continue
to run migrations explicitly as an operator-controlled step.

## Consequences

A migration failure blocks application startup, and the runtime process never
receives the migration URL. Deployments must inspect the migration task's exit
status and logs. Existing Compose modes still have separate YAML files, so
service definitions must be kept behaviorally consistent until shared Compose
configuration is adopted.
