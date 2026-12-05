# Module Boundaries

This table records current ownership and the intended direction. “Partial”
means the boundary exists by convention but is not yet a complete,
mechanically enforced separation.

| Module                       | Responsibility                                                                    | Must not depend on                                          | Status                                                       |
| ---------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| `packages/shared`            | Shared DTOs and runtime validation                                                | Express, React, PostgreSQL, backend implementations         | Partial                                                      |
| Backend domain (target)      | Academic/project invariants and pure rules                                        | HTTP, UI, PostgreSQL clients                                | Not yet a complete module                                    |
| Backend application (target) | Use cases and authorization-aware orchestration                                   | Express, React, SQL clients                                 | Partial; workflows remain in backend services/router         |
| Backend infrastructure       | PostgreSQL, repositories, migrations, adapters                                    | React or web modules                                        | Partial; persistence is mixed into services                  |
| `apps/api`                   | Express, Better Auth integration, HTTP mapping, configuration, logging, lifecycle | Frontend modules                                            | Implemented, but upload/admin routes need further extraction |
| `apps/web`                   | React features, client state, presentation, API client                            | PostgreSQL, server-only credentials, backend implementation | Implemented; large components remain                         |

Dependency expectations:

- Domain modules import only domain code and shared primitives.
- Application use cases depend on domain logic and persistence interfaces.
- Infrastructure implements persistence interfaces and may use PostgreSQL.
- HTTP controllers authenticate and validate, invoke use cases, and map results;
  they do not contain SQL.
- The web application imports shared contracts, not server packages.
- Shared contracts do not import application or infrastructure modules.

These are architectural requirements, not claims that the current code already
meets every rule. The root ESLint configuration enforces selected import
restrictions for shared, backend, web, and API transport code; it does not yet
enforce every layer boundary or create complete domain/application modules.
The Fetch router in `packages/backend/src/index.ts` and broad repository in
`packages/backend/src/repositories/cntxt.ts` are explicit follow-up targets.
