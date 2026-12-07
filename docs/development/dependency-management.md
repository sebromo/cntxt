# Runtime and Dependency Management

## Supported versions

- **Node.js:** 26.x only. `.nvmrc`, the root `engines` range, `.npmrc`, and CI
  use the same major version.
- **npm:** use the npm version bundled with the supported Node.js release.
  `package-lock.json` uses lockfile version 3; use `npm ci` for clean and CI
  installs.
- **PostgreSQL:** 19.x. The API and migrations reject other server majors.
- **Docker:** Docker Engine 26 or newer, with BuildKit enabled.
- **Docker Compose:** Compose plugin 2.27 or newer, plus Buildx 0.14 or newer.
  The production Dockerfiles use BuildKit cache mounts.
- **Browsers:** the latest two stable releases of Chrome, Edge, Firefox, and
  Safari, with JavaScript modules and ECMAScript 2022 support. Internet
  Explorer and legacy embedded webviews are not supported. CI browser
  acceptance currently runs Chromium; Firefox and Safari are not separately
  exercised in CI.

The Docker and Compose minimums are the supported floor. CI runs on the
current GitHub-hosted Docker environment rather than a matrix of those minimum
versions.

## Dependency updates

Dependabot checks npm workspaces, Docker images, and GitHub Actions weekly.
Updates are not grouped or auto-merged; review and merge one focused update at
a time. Keep manifest ranges, `package-lock.json`, Node image digests, and
documentation consistent. Do not combine unrelated framework or major-version
upgrades.

For each update pull request:

1. Review the direct change and its transitive lockfile changes.
2. Check vulnerabilities and available versions:

   ```bash
   npm audit --audit-level=moderate
   npm audit --omit=dev
   npm outdated --all --workspaces --include-workspace-root
   ```

   `npm outdated` can exit non-zero when updates are available; treat it as a
   report, not as the CI acceptance gate. Review severity and actual exposure
   before deciding how to handle findings below the CI threshold.

3. Check dependency resolution and provenance:

   ```bash
   npm ls --all --workspaces
   npm explain <package-name>
   npm run deps:licenses
   ```

   Review the declared licenses and verify every package listed without
   license metadata against its upstream source. Confirm newly added direct
   dependencies are actually used by source code or build/test scripts.

4. Run `npm ci`, `npm run test:all`, and the repository's isolated PostgreSQL
   and browser acceptance command, `npm run test:e2e`.

The CI workflow runs the lockfile-based install, moderate-or-higher npm audit,
full quality suite, and isolated PostgreSQL/browser regression checks for
pull requests. A lockfile-only install is not a substitute for reviewing the
resulting dependency diff and CI checks.

To update dependencies intentionally, change only the selected package range,
then run `npm install` to regenerate the lockfile. Commit both manifest and
lockfile changes. For base images, review the upstream release and security
updates, update the pinned digest without changing unrelated image families,
and rebuild and test the affected image before merging.

## Reproducible local installation

Use Node.js 26.x (`nvm use` reads `.nvmrc`) and install the exact dependency
tree recorded by the committed lockfile:

```bash
npm ci
npm run test:all
```
