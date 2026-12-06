# ADR 0001: Keep CNTXT a TypeScript Modular Monolith

## Status

Accepted.

## Context

CNTXT needs clearer internal boundaries without multiplying deployable
services. Its academic workflows, authentication model, PostgreSQL schema,
React frontend, and Express API are existing product behavior and should not
be replaced to match another project's framework.

## Decision

Keep a single React/Vite frontend, Express/Node API, PostgreSQL database, and
npm-workspace repository. Separate domain, application, infrastructure, API,
web, and shared responsibilities inside that deployment. Retain the current
versioned SQL migrations and Better Auth.

## Alternatives considered

- Replacing the web stack with Next.js.
- Splitting the API or academic import workflow into microservices.
- Replacing the SQL migration history with a new ORM migration system.

These alternatives add migration risk and infrastructure without a demonstrated
CNTXT requirement.

## Consequences

Modules can be tested independently while the product remains one deployment.
The current implementation separates Express transport in `apps/api`, domain
and application responsibilities in `packages/backend`, PostgreSQL adapters
and migrations in that backend package, and browser-safe contracts in
`packages/shared`. Maintain those boundaries with regression coverage; do not
reintroduce HTTP routing or transport concerns into the backend package.
