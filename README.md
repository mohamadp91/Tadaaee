# Tadaee API

Backend for the Tadaee website. Hono on Bun, TypeScript (strict), PostgreSQL with Drizzle
(from branch 2), built as a modular monolith with Clean Architecture.

This repository follows the Backend Engineering Standard. The delivery plan is in
[`docs/architecture/branch-milestones.md`](docs/architecture/branch-milestones.md) and the import
rules are in [`docs/architecture/module-boundaries.md`](docs/architecture/module-boundaries.md).

## Requirements

- [Bun](https://bun.sh) 1.4.5 (see `.bun-version`). It is the runtime and the test runner.
- Node.js 22 with npm. npm is the package manager; commit `package-lock.json`, never `bun.lock`.

## Getting started

```bash
npm ci
cp .env.example .env     # then adjust values
npm run dev              # watch mode; use `npm run dev:pretty` for readable logs
```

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

## API

Everything is under `/api/v1`.

| Method | Path                   | Purpose                                               |
| ------ | ---------------------- | ----------------------------------------------------- |
| GET    | `/api/v1/health/live`  | Liveness: the process is running                      |
| GET    | `/api/v1/health/ready` | Readiness: dependencies can serve traffic. 503 if not |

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
  api/
    health/        liveness and readiness
    create-api-v1.ts
test/              unit/ and integration/ (third-party boundaries), e2e/ (everything else)
scripts/           architecture guard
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
- **Unit and integration tests** exist only for third-party boundaries. Today that is Pino.
- Test APIs are imported explicitly from `bun:test`. Jest and Vitest are not used.
- Each test type has its own config in `test/setup/`.

## Conventions

- Branches: `infra/`, `feat/`, `fix/`, `refactor/`, `test/`, `security/`, `docs/`, `chore/`, `perf/`.
- Commits: Conventional Commits, for example `feat(http): add request body limit`.
- Never commit `.env` or secrets. Only `.env.example` is tracked.
- Log messages and error diagnostics are in English; client-facing messages come from i18n.
