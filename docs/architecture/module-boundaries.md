# Module Boundaries

This table distinguishes implemented boundaries from work that remains. A
folder or interface alone is not considered a completed migration.

| Module                                         | Current responsibility                                                         | Must not depend on                                         | Status                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `packages/shared`                              | Serializable DTOs and browser-safe identity helpers                            | Express, React, PostgreSQL, backend implementations        | Shared types are used by web and backend; project business rules moved to backend domain            |
| `packages/backend/src/domain`                  | Pure project parsing, registration validation, and draft privacy normalization | Application, infrastructure, HTTP, React, PostgreSQL       | Implemented for the project slice; other business rules remain elsewhere                            |
| `packages/backend/src/application`             | Project use case orchestration, errors, and persistence/permission ports       | Infrastructure implementations, Express, React, PostgreSQL | Implemented for project read/save/draft workflows                                                   |
| `packages/backend/src/infrastructure/postgres` | PostgreSQL repository adapters and SQL persistence                             | API transport and frontend                                 | Project adapter and relocated legacy repository; repository still needs capability-based extraction |
| `apps/api/src/http/routes`                     | Express request parsing, actor integration, use-case invocation, HTTP mapping  | SQL and concrete repositories                              | Project endpoints migrated; remaining endpoints use the Fetch compatibility adapter                 |
| `apps/api/src/auth` and auth runtime           | Better Auth session/provider integration                                       | Frontend implementation                                    | Existing boundary retained                                                                          |
| `apps/web/src/features/projects`               | Project workflow state and API orchestration                                   | Backend implementations, PostgreSQL                        | Workflow hook implemented; presentation remains partly in `App.tsx`                                 |
| `apps/web/src` application shell               | Authentication state, navigation, layout, feature composition                  | Backend implementations and PostgreSQL                     | Still contains substantial presentation and non-project workflows                                   |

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

The broad PostgreSQL `CntxtRepository` still contains academic catalog,
curriculum, group, student, project, and draft SQL responsibilities. The
project adapter currently delegates its persistence operations to that class;
it provides an application-owned port and infrastructure boundary, but is not
yet a focused project-only SQL repository.

The Fetch router remains the transport boundary for most existing API
capabilities. Academic administration, access control, academic imports, team
selection/evaluation, results, server settings, and remaining web workflows
need separate vertical migrations. See the prioritized sequence in
[architecture review](architecture-review.md).

## Reference

The current `sebromo/matheng` `main` branch was inspected as a structural
reference. Its useful patterns are isolated pure domain modules,
authorization-aware services, explicit repository boundaries, feature-oriented
frontend modules, and documentation that separates implemented work from
planned work. CNTXT retains React/Vite, Express, PostgreSQL, Better Auth, npm
workspaces, and its SQL migration system; MathEng-specific framework and ORM
choices are not adopted.
