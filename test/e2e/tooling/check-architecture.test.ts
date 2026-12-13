import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const SCRIPT = resolve(import.meta.dir, '../../../scripts/check-architecture.ts')

/** A small, valid project: barrels, allowed layers, env read in config, exit in server. */
const cleanProject: Record<string, string> = {
  'src/common/errors/index.ts': "export { AppError } from './app-error'\n",
  'src/common/errors/app-error.ts': 'export class AppError extends Error {}\n',
  'src/common/http/index.ts': "export { ok } from './ok'\n",
  'src/common/http/ok.ts':
    "import { AppError } from '@/common/errors'\n\nexport const ok = AppError\n",
  'src/common/config/index.ts': "export { read } from './read'\n",
  'src/common/config/read.ts': 'export const read = () => process.env.NODE_ENV\n',
  'src/main.ts': "import { ok } from '@/common/http'\n\nexport const main = ok\n",
  'src/server.ts':
    "import { main } from './main'\n\nexport const stop = () => process.exit(main ? 0 : 1)\n",
  'test/sample.test.ts':
    "import { AppError } from '@/common/errors'\n\nexport const t = AppError\n",
}

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

async function runCheck(extra: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tadaee-arch-'))
  directories.push(root)

  for (const [path, content] of Object.entries({ ...cleanProject, ...extra })) {
    const full = join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }

  const child = Bun.spawn([process.execPath, SCRIPT, '--root', root], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}

describe('architecture check', () => {
  it('passes a project that follows the rules', async () => {
    const result = await runCheck()

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('Architecture check passed')
  })

  it('detects a cycle that goes through barrels and the @/ alias', async () => {
    const result = await runCheck({
      'src/common/cyc-a/index.ts': "export { fromA } from './a'\n",
      'src/common/cyc-a/a.ts':
        "import { fromB } from '@/common/cyc-b'\n\nexport const fromA = () => fromB\n",
      'src/common/cyc-b/index.ts': "export { fromB } from './b'\n",
      'src/common/cyc-b/b.ts':
        "import { fromA } from '@/common/cyc-a'\n\nexport const fromB = () => fromA\n",
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('[no-cycle]')
    expect(result.stderr).toContain('src/common/cyc-a/a.ts -> src/common/cyc-b/index.ts')
  })

  it('detects a direct cycle between two files', async () => {
    const result = await runCheck({
      'src/api/x.ts': "import { y } from './y'\n\nexport const x = y\n",
      'src/api/y.ts': "import { x } from './x'\n\nexport const y = x\n",
    })

    expect(result.stderr).toContain('[no-cycle]')
  })

  it('rejects a deep import into another module', async () => {
    const result = await runCheck({
      'src/deep.ts':
        "import { AppError } from '@/common/errors/app-error'\n\nexport const d = AppError\n",
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('[barrel-only]')
    expect(result.stderr).toContain('@/common/errors')
  })

  it('rejects a deep import from a test as well', async () => {
    const result = await runCheck({
      'test/deep.test.ts':
        "import { AppError } from '@/common/errors/app-error'\n\nexport const d = AppError\n",
    })

    expect(result.stderr).toContain('[barrel-only]')
  })

  it('rejects a file importing the barrel of its own module', async () => {
    const result = await runCheck({
      'src/common/errors/uses-barrel.ts':
        "import { AppError } from '@/common/errors'\n\nexport const b = AppError\n",
    })

    expect(result.stderr).toContain('[no-own-barrel]')
  })

  it('rejects an import against the layer direction', async () => {
    const result = await runCheck({
      'src/common/errors/imports-up.ts':
        "import { ok } from '@/common/http'\n\nexport const u = ok\n",
    })

    expect(result.stderr).toContain('[layer-direction]')
    expect(result.stderr).toContain('src/common/errors may not import src/common/http')
  })

  it('rejects a feature importing another feature', async () => {
    const result = await runCheck({
      'src/api/alpha/index.ts': "export { alpha } from './alpha'\n",
      'src/api/alpha/alpha.ts': 'export const alpha = 1\n',
      'src/api/beta/index.ts': "export { beta } from './beta'\n",
      'src/api/beta/beta.ts': "import { alpha } from '@/api/alpha'\n\nexport const beta = alpha\n",
    })

    expect(result.stderr).toContain('[layer-direction]')
  })

  it('requires new common modules to be registered', async () => {
    const result = await runCheck({
      'src/common/newmod/index.ts': "export { n } from './n'\n",
      'src/common/newmod/n.ts':
        "import { AppError } from '@/common/errors'\n\nexport const n = AppError\n",
    })

    expect(result.stderr).toContain('[layer-unknown]')
  })

  it('rejects environment access outside the config module', async () => {
    const result = await runCheck({
      'src/common/http/env.ts': 'export const leaked = Bun.env.SECRET\n',
    })

    expect(result.stderr).toContain('[env-access]')
  })

  it('rejects process.exit outside the server entry point', async () => {
    const result = await runCheck({
      'src/common/errors/exits.ts': 'export const die = (): never => process.exit(1)\n',
    })

    expect(result.stderr).toContain('[process-exit]')
  })

  it('rejects a framework import in an HTTP-free module', async () => {
    const result = await runCheck({
      'src/common/errors/uses-hono.ts': "import { Hono } from 'hono'\n\nexport const h = Hono\n",
    })

    expect(result.stderr).toContain('[forbidden-package]')
  })

  it('keeps domain and application layers free of infrastructure', async () => {
    const result = await runCheck({
      'src/api/users/domain/user.ts': "import { sql } from 'drizzle-orm'\n\nexport const u = sql\n",
    })

    expect(result.stderr).toContain('[forbidden-package]')
  })

  it('rejects production code importing test code', async () => {
    const result = await runCheck({
      'test/helper.ts': 'export const h = 1\n',
      'src/uses-test.ts': "import { h } from '@test/helper'\n\nexport const t = h\n",
    })

    expect(result.stderr).toContain('[src-imports-test]')
  })

  it('reports an import that does not resolve', async () => {
    const result = await runCheck({
      'src/broken.ts': "import { nope } from './does-not-exist'\n\nexport const b = nope\n",
    })

    expect(result.stderr).toContain('[unresolved-import]')
  })

  it('does not mistake comments for imports or environment reads', async () => {
    const result = await runCheck({
      'src/common/http/comments.ts':
        "// import { x } from '@/common/errors/app-error'\n/**\n * uses process.env and process.exit(1) in prose\n */\nexport const c = 1\n",
    })

    expect(result.exitCode).toBe(0)
  })

  describe('data modules', () => {
    const barrel = (name: string, exportName: string) => ({
      [`src/common/${name}/index.ts`]: `export { ${exportName} } from './${name}'\n`,
      [`src/common/${name}/${name}.ts`]: `export const ${exportName} = 1\n`,
    })

    it('keeps table definitions in a feature infrastructure folder', async () => {
      const wrong = await runCheck({
        'src/api/users/domain/user.model.ts': 'export const user = 1\n',
      })
      const right = await runCheck({
        'src/api/users/infrastructure/user.model.ts': 'export const user = 1\n',
      })

      expect(wrong.stderr).toContain('[model-location]')
      expect(right.exitCode).toBe(0)
    })

    it('lets only the database module import database drivers', async () => {
      const outside = await runCheck({
        ...barrel('cache', 'cache'),
        'src/common/cache/driver.ts': "import { sql } from 'drizzle-orm'\n\nexport const s = sql\n",
      })
      const inside = await runCheck({
        ...barrel('database', 'database'),
        'src/common/database/driver.ts':
          "import { sql } from 'drizzle-orm'\n\nexport const s = sql\n",
      })

      expect(outside.stderr).toContain('[forbidden-package]')
      expect(inside.exitCode).toBe(0)
    })

    it.each([
      ['cache importing the database', 'cache', 'database'],
      ['the database importing the cache', 'database', 'cache'],
      ['storage importing the database', 'storage', 'database'],
      ['storage importing the cache', 'storage', 'cache'],
      ['pagination importing the database', 'pagination', 'database'],
    ])('rejects %s', async (_label, from, to) => {
      const result = await runCheck({
        ...barrel(from, from),
        ...barrel(to, to),
        [`src/common/${from}/uses-${to}.ts`]: `import { ${to} } from '@/common/${to}'\n\nexport const u = ${to}\n`,
      })

      expect(result.stderr).toContain('[layer-direction]')
    })

    it('lets a feature use the data modules but not config or resilience', async () => {
      const feature = (module: string) => ({
        ...barrel(module, module),
        'src/api/users/index.ts': "export { users } from './users'\n",
        'src/api/users/users.ts': `import { ${module} } from '@/common/${module}'\n\nexport const users = ${module}\n`,
      })

      for (const allowed of ['database', 'cache', 'storage', 'pagination', 'ids']) {
        expect((await runCheck(feature(allowed))).exitCode).toBe(0)
      }
      for (const forbidden of ['config', 'resilience']) {
        expect((await runCheck(feature(forbidden))).stderr).toContain('[layer-direction]')
      }
    })
  })

  it('reports every violation in one run, with file and line', async () => {
    const result = await runCheck({
      'src/common/errors/a.ts': "import { ok } from '@/common/http'\n\nexport const a = ok\n",
      'src/common/errors/b.ts': 'export const b = process.env.X\n',
    })

    expect(result.stderr).toContain('src/common/errors/a.ts:1')
    expect(result.stderr).toContain('src/common/errors/b.ts:1')
    expect(result.stderr).toMatch(/\d+ violation\(s\)/)
  })
})
