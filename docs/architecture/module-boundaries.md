# Module boundaries, barrel files, and import cycles

Barrel files (`index.ts`) give every module one public entry point. Used carelessly they are the
most common source of import cycles. These rules prevent that, and `npm run check:architecture`
enforces them on every change and in CI.

## Rules

1. **A module is a folder with an `index.ts`.** The barrel contains only explicit re-exports
   (`export { x } from './x'`, `export type { T } from './t'`). It holds no logic and does not use
   `export *`, so the public surface is a deliberate list.
2. **Code outside a module imports it only through its barrel.**
   `import { AppError } from '@/common/errors'` is allowed. `@/common/errors/app-error` is not
   (`barrel-only`).
3. **Code inside a module imports its siblings directly and never its own barrel.**
   In `src/common/http/error-handler.ts`, write `./error-response`, not `@/common/http` and not
   `.`. Importing your own barrel is how `a.ts -> index.ts -> b.ts -> index.ts -> a.ts` cycles start
   (`no-own-barrel`). The same applies to any enclosing barrel.
4. **Dependencies point one way.** Modules may import only the modules listed below. Anything else
   is a `layer-direction` error, and a new `src/common/*` module must be registered in
   `LAYER_RULES` in `scripts/check-architecture.ts` (`layer-unknown`).
5. **No cycles anywhere** (`no-cycle`). The report prints one concrete cycle.
6. **Frameworks stay at the edges.** `config`, `errors`, `i18n`, and `logger` never import Hono.
   Under `src/api/<feature>/`, the `domain` and `application` folders never import Hono, Drizzle,
   Pino, or other infrastructure (`forbidden-package`).
7. **Only `src/common/config` reads the environment** (`env-access`), and **only `src/server.ts`
   calls `process.exit`** (`process-exit`).
8. **Production code never imports test code** (`src-imports-test`).

## Layers

```text
config      -> (nothing)
i18n        -> (nothing)
ids         -> (nothing)
logger      -> (nothing)
errors      -> i18n                      (types only: message keys)
resilience  -> logger
pagination  -> errors
database    -> config, errors, i18n, ids, logger, pagination
cache       -> config, logger, resilience
storage     -> config, errors, ids, logger, resilience
http        -> errors, i18n, logger
middleware  -> errors, http, i18n, logger
security    -> config, errors, http
api/<feat>  -> cache, database, errors, http, i18n, ids, logger, pagination, storage
                                              (features never import each other,
                                               and never config or resilience)
src/api     -> its own features, plus the common modules above
main.ts     -> everything                (composition root)
server.ts   -> main
```

Two more rules keep the data modules honest:

- Only `src/common/database` and feature `*.model.ts` files import database drivers
  (`drizzle-orm`, `postgres`, `@electric-sql/pglite`). Every other common module gets
  `forbidden-package`.
- A `*.model.ts` file must live in an `infrastructure` folder (`model-location`).

`middleware` and `security` are siblings and must not import each other.

## Adding a module

1. Create `src/common/<name>/` (or `src/api/<feature>/`) with files and an `index.ts` barrel.
2. For a common module, add its allowed dependencies to `LAYER_RULES`.
3. Import siblings with relative paths and other modules through their barrels.
4. Run `npm run check:architecture`.

## Why there are two cycle checks

Biome's `noImportCycles` rule is enabled and catches cycles built from relative imports. It does
not follow the `@/` path alias, so a cycle that goes through an alias passes lint silently. This was
verified directly while building branch 1. `scripts/check-architecture.ts` resolves aliases and
barrels, so it catches those cycles. Both checks run in CI.
