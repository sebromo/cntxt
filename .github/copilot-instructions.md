# CNTXT Repository Copilot Instructions

## 1. Instruction Hierarchy

- Read and follow the root `agents.md`. It defines the architecture, engineering standards, security requirements, and data-preservation rules.
- This file defines additional Copilot execution requirements.
- `TESTING.md` is the canonical source for test selection, commands, test environments, and acceptance procedures.
- The user's task prompt defines the requested objective and scope.
- Do not assume the current workspace matches a remote branch, an earlier audit, or a previous architectural description. Inspect the actual repository and Git state.

## 2. Efficient Engineering Workflow

- Before substantial changes, inspect the relevant source files, package scripts, dependencies, existing tests, and Git state.
- Understand the affected behavior before editing.
- Divide large tasks into independently testable implementation milestones.
- Batch related changes into coherent implementation units.
- Do not run tests after every individual edit, line, punctuation change, or file modification.
- Select tests using the matrix in `TESTING.md`.
- Run the smallest relevant validation after a coherent implementation change.
- Expand validation only when the changed behavior or its dependencies justify it.
- After a localized correction, rerun the failed test or smallest affected test group first.
- Do not repeat successful unrelated tests.
- Run `npm run test:all` at completed implementation milestones and before final delivery of substantial work.
- Do not redundantly execute typechecking, unit tests, and builds immediately after `npm run test:all` unless investigating a specific failure.
- Documentation-only changes do not require application tests when executable behavior is unchanged.

## 3. Testing and Reporting

- Own routine testing end to end using the available terminal, browser, and workspace tools.
- Do not ask the user to execute commands, inspect logs, open URLs, or verify results as a substitute for testing.
- Follow `TESTING.md` for exact commands and environment requirements.
- Do not invent test commands or substitute an easier test environment for a documented acceptance procedure.
- Do not claim an opt-in integration test passed when it was skipped.
- Do not run database integration suites concurrently against the same database unless isolation has been established.
- Use only synthetic data and isolated test infrastructure.
- Never use institutional or production databases for automated tests.
- Before reporting completion, distinguish:
  - Tests actually executed and passed.
  - Tests executed and failed.
  - Tests skipped.
  - Tests blocked by unavailable infrastructure or external services.
- Never claim a browser, Docker, database, or deployment test passed based only on unit tests, a health response, or a successful image build.

## 4. Isolated PostgreSQL and Browser Acceptance

- Follow the current `TESTING.md` procedure; run `npm run test:e2e` for local PostgreSQL integration and browser regressions.
- The runner creates fresh PostgreSQL 19 databases and synthetic fixtures, then removes its exact temporary container, anonymous database volume, image tag, and logs on exit.
- Do not use a persistent test database, `.env.docker-test`, a named test volume, an institutional database, or the normal application Compose database.
- The CSV preview browser test must use the repository fixtures, preserve the per-file 60-second limit, and never click **Confirmar aplicación**.
- Never print credentials, tokens, connection strings, or CSV personal data.
- The runner requires direct Docker access or authorized non-interactive `sudo -n`; never initiate an interactive privilege prompt or ask the user for a password.
- If Docker is unavailable, report the exact blocker. Do not use an operational database or bypass the isolated runner.

## 5. Test Infrastructure Changes

If implementation changes affect Compose services, migration execution, database initialization, health checks, environment variables, or test startup behavior:

- Update the relevant scripts and `TESTING.md`.
- Preserve test database isolation and automatic cleanup.
- Ensure migrations complete successfully before dependent services and acceptance tests start.
- Run Better Auth schema migrations before application SQL migrations, which depend on `cntxt."user"`.
- Verify that cleanup can remove only resources created by the current isolated run.
- Verify that no test environment can connect accidentally to institutional or production databases.

Keep the test instructions, scripts, and actual implementation consistent.

## 6. Git and Delivery

- Preserve unrelated user changes in the working tree.
- Never discard, reset, overwrite, or reformat unrelated modifications.
- Do not commit secrets, credentials, local environment files, institutional data, generated test data, or build artifacts.
- Review the final diff before committing.
- Run the required final validation before declaring the task complete.
- Commit related implementation milestones with meaningful messages when requested.
- Push only to the branch and remote specified by the user.
- Never force-push or rewrite shared Git history without explicit authorization.
- Report the final branch, commit, push status, and validation results accurately.