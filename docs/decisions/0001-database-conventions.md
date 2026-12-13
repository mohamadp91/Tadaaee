# 1. Database conventions

Status: accepted (branch 2)

## Context

Branch 2 introduces PostgreSQL. Several conventions have to be fixed before any feature adds a
table, because changing them later means rewriting migrations.

## Decision

- **One PostgreSQL schema.** Features do not get their own schemas. A feature owns its tables,
  not a namespace.
- **Table definitions live with their feature**, in `src/api/<feature>/infrastructure/**/*.model.ts`.
  `drizzle.config.ts` finds them with one glob, and the architecture check rejects a `*.model.ts`
  outside an `infrastructure` folder.
- **Primary keys are UUIDv7**, generated in the application (`generateId`). Time-ordered keys
  append to the end of the index, which is faster for inserts than random UUIDv4 and gives
  keyset pagination a natural order. The cost is that an id reveals roughly when a row was
  created, so an id is never used as a secret or an access token.
- **Instants are `timestamptz(3)`**: UTC, millisecond precision. JavaScript dates hold
  milliseconds. A cursor built from a coarser value than the column would skip or repeat rows,
  so the column precision is matched to the language.
- **Names are `snake_case`**, mapped by Drizzle's `casing` setting. Tables are plural.
- **Collections use cursor pagination** on `(created_at, id)` with a row-value comparison, so
  ties are exact and one composite index serves the query.
- **Migrations are a separate deployment step** (`npm run db:migrate`), never run at startup.
  The running application's connection is created without permission to migrate.
- **PGlite is for development and tests.** Configuration refuses it in production.

## Alternatives considered

- UUIDv4 keys: simpler and leak nothing, but random inserts fragment the index.
- A schema per feature: stronger isolation, but more migration and permission overhead than
  this project needs.
- `timestamptz` with microseconds: more precise than the application can represent.

## Consequences

Every feature table starts from `idColumn()` and `timestamps()` in `@/common/database`. A
migration that changes a convention is a deliberate, reviewed event.
