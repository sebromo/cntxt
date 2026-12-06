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

## 4. Protected CSV Acceptance Environment

The disposable CSV acceptance workflow is an established test contract.

- Follow the exact procedure in `TESTING.md`.
- Use only the `cntxt-csv-test` Compose project and `.env.docker-test`.
- Use `bash scripts/docker-test-stack.sh up` to start each acceptance run.
- Use the documented graphical browser workflow.
- Use the repository's two documented CSV fixtures.
- Inspect previews only. Never click **Confirmar aplicación**.
- Enforce the documented 60-second limit per file.
- Use Docker Compose v2 with Buildx/BuildKit; do not bypass the Dockerfile cache-mount build requirements.
- Always execute `bash scripts/docker-test-stack.sh down` after each run, including failures and timeouts.
- Preserve the test database and branding volumes unless an explicitly authorized reset is required.
- Never use institutional or production databases.
- Never print credentials, tokens, connection strings, or CSV personal data.
- Do not run CSV acceptance for unrelated application changes.

The stack script must use direct Docker access or authorized non-interactive `sudo -n`. Never initiate an interactive privilege prompt or ask the user for a password.

If Docker access is unavailable, report the exact blocker. Do not substitute another Compose project, port, database, or test route.

## 5. Test Infrastructure Changes

If implementation changes affect Compose services, migration execution, database initialization, health checks, environment variables, or test startup behavior:

- Update the relevant scripts and `TESTING.md`.
- Preserve the isolation of all disposable test environments.
- Preserve the CSV acceptance contract unless the user explicitly approves a change.
- Ensure migrations complete successfully before dependent services and acceptance tests start.
- Verify that cleanup cannot remove volumes belonging to other Compose projects.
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