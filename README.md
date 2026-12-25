# Tadaee API

Backend for the Tadaee website. Hono on Bun, TypeScript (strict), PostgreSQL with Drizzle,
Redis for caching, and S3-compatible file storage, built as a modular monolith with Clean
Architecture.

This repository follows the Backend Engineering Standard. The delivery plan is in
[`docs/architecture/branch-milestones.md`](docs/architecture/branch-milestones.md) and the import
rules are in [`docs/architecture/module-boundaries.md`](docs/architecture/module-boundaries.md).

## Requirements

- [Bun](https://bun.sh) 1.4.5 (see `.bun-version`). It is the runtime and the test runner.
- Node.js 22 with npm. npm is the package manager; commit `package-lock.json`, never `bun.lock`.
- PostgreSQL, the newest stable release (18 at the time of writing). Redis is optional in
  development and required in production.

## Getting started

```bash
npm ci
cp .env.example .env     # then adjust values (see "Local services" below)
npm run db:migrate       # applies migrations, once there are any
npm run dev              # watch mode; use `npm run dev:pretty` for readable logs
```

The server checks its database before it starts listening, and exits with a clear log line if
the database is unreachable.

The server listens on `http://127.0.0.1:3000`. Try:

```bash
curl -s http://127.0.0.1:3000/api/v1/health/live
curl -s -H 'Accept-Language: en' http://127.0.0.1:3000/api/v1/health/ready
```

## Scripts

| Script                                                | Purpose                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| `npm run dev` / `dev:pretty`                          | Run with file watching (`dev:pretty` pipes logs through pino-pretty) |
| `npm run build` / `npm start`                         | Bundle to `dist/` (dependencies stay external) and run the bundle    |
| `npm run check`                                       | Biome format check and lint                                          |
| `npm run format` / `lint:fix`                         | Apply Biome fixes                                                    |
| `npm run check:architecture`                          | Import cycles, barrel rules, layer direction, env and exit rules     |
| `npm run typecheck`                                   | TypeScript, strict                                                   |
| `npm run test:unit` / `test:integration` / `test:e2e` | One test type each, each with its own Bun config                     |
| `npm test`                                            | All three test types                                                 |
| `npm run ci`                                          | Everything CI runs: check, architecture, typecheck, test, build      |

## Configuration

All configuration comes from environment variables, validated at startup by
`src/common/config`. Startup fails with a clear message that names the variable and never prints
its value. An empty value counts as unset. See `.env.example` for a ready-to-copy file.

| Variable                    | Default     | Meaning                                                                 |
| --------------------------- | ----------- | ----------------------------------------------------------------------- |
| `NODE_ENV`                  | required    | `development`, `test`, or `production`                                  |
| `HOST`                      | `127.0.0.1` | Listening address. Use `0.0.0.0` in containers                          |
| `PORT`                      | `3000`      | Listening port (`0` picks a free port)                                  |
| `LOG_LEVEL`                 | `info`      | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`            |
| `CORS_ALLOWED_ORIGINS`      | empty       | Exact origins, comma separated. No wildcard. Production requires https  |
| `BODY_LIMIT_BYTES`          | `1048576`   | Maximum request body size                                               |
| `TRUST_INCOMING_REQUEST_ID` | `false`     | Accept a well-formed `X-Request-Id`; enable only behind a trusted proxy |
| `HEALTH_CHECK_TIMEOUT_MS`   | `2000`      | Time one readiness check may take                                       |
| `SHUTDOWN_TIMEOUT_MS`       | `10000`     | Time allowed for graceful shutdown                                      |
| `I18N_LOCALES`              | `fa,en`     | Supported locales                                                       |
| `I18N_DEFAULT_LOCALE`       | `fa`        | Must be one of `I18N_LOCALES`                                           |
| `AUTH_JWT_SECRET`           | generated   | At least 32 characters. Required in production                          |
| `AUTH_CSRF_SECRET`          | generated   | At least 32 characters. Required in production                          |

### Database, cache, and storage variables

`.env.example` lists every variable with comments. The ones that matter most:

| Variable                                                          | Meaning                                                                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `DB_ENGINE`                                                       | `postgres`, or `pglite` (embedded; development and tests only, refused in production)                                    |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_APP_USERNAME`, `DB_PASSWORD` | PostgreSQL connection                                                                                                    |
| `DB_SSL_MODE`                                                     | `disable`, `require` (encrypted, certificate not verified), or `verify-full` (recommended). Production refuses `disable` |
| `POSTGRES_CA_PATH`                                                | Trusted CA for `verify-full`. Omit to use the system trust store                                                         |
| `POSTGRES_APP_CERT_PATH`, `POSTGRES_APP_KEY_PATH`                 | Optional client certificate (mutual TLS); set both or neither                                                            |
| `DB_STATEMENT_TIMEOUT_MS`                                         | A query running longer than this is cancelled (default 10 s)                                                             |
| `REDIS_URL`                                                       | `redis://` or `rediss://`. Unset disables the cache. Production requires `rediss://`                                     |
| `STORAGE_DRIVER`                                                  | `local` or `s3`. Production with `s3` requires an https `S3_ENDPOINT`                                                    |

Secrets such as `DB_PASSWORD`, `REDIS_URL` (it can contain a password), and `S3_SECRET_ACCESS_KEY`
are never logged and never appear in startup errors.

## Local services

PostgreSQL, for example in Docker (this repository ships no compose file):

```bash
docker run --name tadaee-postgres -d -p 5432:5432 \
  -e POSTGRES_USER=tadaee_app -e POSTGRES_PASSWORD=change-me -e POSTGRES_DB=tadaee \
  postgres:18
```

Then set `DB_ENGINE=postgres`, `DB_PASSWORD=change-me`, and leave `DB_SSL_MODE=disable` for local
work. Redis is installed locally: `redis-server`, with `REDIS_URL=redis://127.0.0.1:6379`.
To work with no services at all, use `DB_ENGINE=pglite` and leave `REDIS_URL` unset.

Production should use `DB_SSL_MODE=verify-full` with `POSTGRES_CA_PATH`, a `rediss://` URL, and an
https S3 endpoint. Startup refuses a production configuration that does less.

## Adding a table

1. Create `src/api/<feature>/infrastructure/<name>.model.ts` using `idColumn()` and `timestamps()`
   from `@/common/database`.
2. `npm run db:generate`, then read the generated SQL in `drizzle/migrations`.
3. Commit the model and the migration together.
4. The deployment runs `npm run db:migrate` before starting the new version.

Never edit a migration that has been applied. Add a new one.

## API

Everything is under `/api/v1`.

| Method     | Path                               | Purpose                                               |
| ---------- | ---------------------------------- | ----------------------------------------------------- |
| GET        | `/api/v1/health/live`              | Liveness: the process is running                      |
| GET        | `/api/v1/health/ready`             | Readiness: dependencies can serve traffic. 503 if not |
| POST       | `/api/v1/admin/auth/sign-in`       | Sign in                                               |
| POST       | `/api/v1/admin/auth/refresh`       | Rotate the session tokens                             |
| POST       | `/api/v1/admin/auth/logout`        | End the session                                       |
| GET        | `/api/v1/admin/auth/me`            | Current user                                          |
| GET, POST  | `/api/v1/admin/users`              | List and create users                                 |
| GET, PATCH | `/api/v1/admin/users/:id`          | Read and update a user                                |
| PUT        | `/api/v1/admin/users/:id/password` | Reset a user's password                               |
| PATCH      | `/api/v1/admin/profile`            | Change your own name                                  |
| PUT        | `/api/v1/admin/profile/password`   | Change your own password                              |

## First admin

After `npm run db:migrate`:

```bash
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
ADMIN_EMAIL=you@example.com npm run admin:create
unset ADMIN_PASSWORD
```

Every JSON response uses one envelope. Messages are localized from `Accept-Language`; the `code`
is stable and never translated.

```json
{
  "status": 200,
  "message": "...",
  "code": "SERVICE_ALIVE",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "path": "/api/v1/health/live",
  "data": { "status": "up" }
}
```

Errors use the same fields without `data`. Validation errors add `details`
(`field`, `code`, localized `message`). Cursor-paginated collections return
`items`, `nextCursor`, and `hasNextPage`.

## Layout

```text
src/
  main.ts          composition root: builds the app, opens no socket
  server.ts        process entry: serves, handles signals, graceful shutdown
  common/
    config/        validated, immutable configuration (only reader of the environment)
    errors/        AppError taxonomy and stable error codes (no HTTP knowledge)
    i18n/          translation service, locale resolution, fa and en catalogs
    logger/        Pino behind a small interface, with redaction
    http/          response envelope, error handler, Zod validation, shared types
    middleware/    request ID, locale, request logging
    security/      security headers, CORS, body limit, content-type guard
    ids/           UUIDv7 generation
    resilience/    circuit breaker (Opossum) for calls to remote dependencies
    pagination/    opaque cursors and the page shape
    database/      PostgreSQL and PGlite connection, columns, transactions, error translation, keyset queries
    cache/         Redis cache with an outage policy
    storage/       file storage port with local-disk and S3-compatible adapters
  api/
    health/        liveness and readiness
    create-api-v1.ts
test/              unit/ and integration/ (third-party boundaries), e2e/ (everything else)
scripts/           architecture guard and the migration command
drizzle/           generated migrations (committed)
docs/              architecture notes and the delivery plan
```

## Middleware order

Set in `src/main.ts` and tested end to end:

1. Request ID. 2. Locale (so errors raised by any later step can be localized).
2. Request logging (one line per request, including blocked ones). 4. Security headers.
3. CORS. 6. Body size limit. 7. Content-type guard (JSON only, on `/api/v1`).
   Then routes, then the global error handler and the not-found handler.

## Testing

- **End-to-end tests** cover all first-party behavior through the real application, in process,
  plus real server processes for startup, shutdown, and configuration failures.
- **Unit and integration tests** exist only for third-party boundaries: Pino, the circuit
  breaker, the PostgreSQL and PGlite connection layer, the Redis cache, and the storage adapters.
- Test APIs are imported explicitly from `bun:test`. Jest and Vitest are not used.
- Each test type has its own config in `test/setup/` (the preload script) and its own timeout,
  set with `--timeout` in the npm scripts: 2 s for unit, 20 s for integration, 30 s for E2E. Bun
  ignores a `timeout` key in bunfig, so the flag is the only place it takes effect.

### Testing against real services

Tests that need PostgreSQL, Redis, or an S3 endpoint run only when these variables are set;
otherwise they are skipped, and PGlite and the in-memory fakes still run. CI sets all of them.

| Variable                                                   | Enables                                                                         |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `TEST_POSTGRES_HOST`, `_PORT`, `_DB`, `_USER`, `_PASSWORD` | Real PostgreSQL: connection, concurrency, timeouts, startup                     |
| `TEST_POSTGRES_CA_PATH`                                    | Verified-TLS tests (a CA that signed the server certificate)                    |
| `TEST_POSTGRES_OTHER_CA_PATH`                              | The "wrong CA is refused" tests                                                 |
| `TEST_REDIS_URL`                                           | Live Redis tests. `TEST_REDIS_TLS_URL` with `TEST_REDIS_CA_PATH` adds TLS tests |
| `TEST_S3_ENDPOINT`, `TEST_S3_BUCKET`                       | The S3 adapter contract tests (the bucket must exist)                           |

## Conventions

- Branches: `infra/`, `feat/`, `fix/`, `refactor/`, `test/`, `security/`, `docs/`, `chore/`, `perf/`.
- Commits: Conventional Commits, for example `feat(http): add request body limit`.
- Never commit `.env` or secrets. Only `.env.example` is tracked.
- Log messages and error diagnostics are in English; client-facing messages come from i18n.
