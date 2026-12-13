import { defineConfig } from 'drizzle-kit'

/**
 * Used only for `npm run db:generate` and `db:check`, which read the table definitions
 * (`*.model.ts` in each feature's infrastructure folder) and need no database connection.
 * Migrations are applied by `npm run db:migrate`, never by drizzle-kit, so credentials
 * are deliberately absent here.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/**/*.model.ts',
  out: './drizzle/migrations',
  casing: 'snake_case',
  strict: true,
  verbose: true,
})
