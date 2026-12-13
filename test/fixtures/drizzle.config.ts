import { defineConfig } from 'drizzle-kit'

/**
 * Regenerates the test migration from the test models. Only needed when
 * test/helpers/db/items.model.ts changes:
 *
 *   npx drizzle-kit generate --config test/fixtures/drizzle.config.ts
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './test/helpers/db/*.model.ts',
  out: './test/fixtures/migrations',
  casing: 'snake_case',
})
