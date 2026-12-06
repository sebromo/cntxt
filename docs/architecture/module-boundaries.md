# Module Boundaries

This table distinguishes implemented boundaries from work that remains. A
folder or interface alone is not considered a completed migration.

| Module                                         | Current responsibility                                                              | Must not depend on                                         | Status                                                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `packages/shared`                              | Serializable DTOs and browser-safe identity helpers                                 | Express, React, PostgreSQL, backend implementations        | Shared types are used by web and backend; project business rules moved to backend domain           |
| `packages/backend/src/domain`                  | Pure project parsing, academic-record validation, and draft privacy normalization   | Application, infrastructure, HTTP, React, PostgreSQL       | Project policies and the academic-record policy slice are implemented                              |
| `packages/backend/src/application`             | Project and academic-administration use cases, errors, and persistence/access ports | Infrastructure implementations, Express, React, PostgreSQL | Project workflows and academic records, overrides, audit, and teacher identity linking migrated    |
| `packages/backend/src/infrastructure/postgres` | PostgreSQL repository adapters and SQL persistence                                  | API transport and frontend                                 | Focused project and academic-administration adapters own their respective SQL                      |
| `apps/api/src/http/routes`                     | Express request parsing, actor integration, use-case invocation, HTTP mapping       | SQL and concrete repositories                              | Project and academic-record administration endpoints migrated; other endpoints remain Fetch-backed |
| `apps/api/src/auth` and auth runtime           | Better Auth session/provider integration                                            | Frontend implementation                                    | Existing boundary retained                                                                         |
| `apps/web/src/features/projects`               | Project workflow state and API orchestration                                        | Backend implementations, PostgreSQL                        | Workflow hook implemented; presentation remains partly in `App.tsx`                                |
| `apps/web/src` application shell               | Authentication state, navigation, layout, feature composition                       | Backend implementations and PostgreSQL                     | Still contains substantial presentation and non-project workflows                                  |

## Dependency rules

The intended direction is:

```text
web ──► shared contracts
API HTTP/auth ──► application ──► domain
                         │
                         ▼
                  application ports ◄── infrastructure
                                            │
                                            ▼
                                        PostgreSQL
```

ESLint enforces import restrictions for:

- Shared code against backend implementations, React, Express, and PostgreSQL.
- Domain code against application, infrastructure, API, React, Express, and
  PostgreSQL modules.
- Application code against infrastructure implementations, API, React,
  Express, and PostgreSQL modules.
- Infrastructure code against API and frontend modules.
- Express HTTP controllers against concrete repositories and SQL clients.
- Frontend code against backend and API implementations.

The API composition root is intentionally allowed to construct infrastructure
adapters and inject application services. Transport-neutral application code
does not receive `BackendEnv` or a PostgreSQL connection.

## Not yet separated

`PostgresProjectRepository` owns project and draft SQL operations, including
transactions, advisory locks, project/draft version checks, academic
validation, audit/bulk writes, and draft deletion. It does not import or
delegate to `CntxtRepository`; it shares narrowly scoped SQL helpers for
catalog and authorized-group lookups. The broad `CntxtRepository` remains for
academic catalog, curriculum, group, and student persistence.

The Fetch router remains the transport boundary for most existing API
capabilities. Academic import workflows, site-role/access management, team
selection/evaluation, results, server settings, and remaining web workflows
need separate vertical migrations. Academic CSV imports are not part of the
academic-record administration slice. See the prioritized sequence in
[architecture review](architecture-review.md).

## Reference

The current `sebromo/matheng` `main` branch was inspected as a structural
reference. Its useful patterns are isolated pure domain modules,
authorization-aware services, explicit repository boundaries, feature-oriented
frontend modules, and documentation that separates implemented work from
planned work. CNTXT retains React/Vite, Express, PostgreSQL, Better Auth, npm
workspaces, and its SQL migration system; MathEng-specific framework and ORM
choices are not adopted.
