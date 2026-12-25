/**
 * Architecture guard. Run with `npm run check:architecture`.
 *
 * Biome's `noImportCycles` does not follow tsconfig path aliases (`@/...`), so cycles
 * that go through an alias would pass lint silently. This script resolves aliases and
 * enforces the module rules that keep barrels and layers from creating cycles:
 *
 *  no-cycle            no import cycles, counting barrel re-exports and aliases
 *  barrel-only         code outside a module imports it through its index.ts, never a deep file
 *  no-own-barrel       code inside a module never imports its own (or an enclosing) barrel
 *  layer-direction     modules import only the modules they are allowed to depend on
 *  layer-unknown       every common/api module is registered in LAYER_RULES
 *  forbidden-package   framework-free layers do not import frameworks or infrastructure
 *  model-location      *.model.ts table definitions live in a feature's infrastructure folder
 *  src-imports-test    production code never imports test code
 *  env-access          only src/common/config reads the environment
 *  process-exit        only src/server.ts terminates the process
 *  unresolved-import   every relative or aliased import resolves to a file
 *
 * Options: --root <dir>  project root (default: the current directory)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'

interface Violation {
  readonly file: string
  readonly line: number
  readonly rule: string
  readonly message: string
}

interface ImportRef {
  readonly specifier: string
  readonly line: number
}

interface Edge {
  readonly to: string
  readonly line: number
}

const SCANNED_ROOTS = ['src', 'test'] as const
const RESOLVE_SUFFIXES = ['', '.ts', '.json', '/index.ts'] as const

/** Which sibling modules each common module may import. Keys are module directories. */
const LAYER_RULES: Readonly<Record<string, readonly string[]>> = {
  'src/common/audit': ['src/common/database'],
  'src/common/config': [],
  'src/common/i18n': [],
  'src/common/ids': [],
  'src/common/logger': [],
  'src/common/errors': ['src/common/i18n'],
  'src/common/resilience': ['src/common/logger'],
  'src/common/pagination': ['src/common/errors'],
  'src/common/database': [
    'src/common/config',
    'src/common/errors',
    'src/common/i18n',
    'src/common/ids',
    'src/common/logger',
    'src/common/pagination',
  ],
  'src/common/cache': ['src/common/config', 'src/common/logger', 'src/common/resilience'],
  'src/common/storage': [
    'src/common/config',
    'src/common/errors',
    'src/common/ids',
    'src/common/logger',
    'src/common/resilience',
  ],
  'src/common/http': ['src/common/errors', 'src/common/i18n', 'src/common/logger'],
  'src/common/middleware': [
    'src/common/errors',
    'src/common/http',
    'src/common/i18n',
    'src/common/logger',
  ],
  'src/common/security': ['src/common/config', 'src/common/errors', 'src/common/http'],
}

/** What feature modules under src/api/<feature> may import from common. */
const API_ALLOWED_COMMON: readonly string[] = [
  'src/common/audit',
  'src/common/cache',
  'src/common/database',
  'src/common/errors',
  'src/common/http',
  'src/common/i18n',
  'src/common/ids',
  'src/common/logger',
  'src/common/pagination',
  'src/common/storage',
  'src/common/security',
]

const INFRASTRUCTURE_PACKAGES = [
  'hono',
  'drizzle-orm',
  'pino',
  'postgres',
  'ioredis',
  'redis',
  '@electric-sql/pglite',
  'opossum',
] as const

const FORBIDDEN_PACKAGES: ReadonlyArray<{
  readonly paths: RegExp
  readonly packages: readonly string[]
  readonly reason: string
}> = [
  {
    paths: /^src\/api\/[^/]+\/(domain|application)\//,
    packages: INFRASTRUCTURE_PACKAGES,
    reason: 'domain and application layers must not depend on frameworks or infrastructure',
  },
  {
    paths:
      /^src\/common\/(errors|config|i18n|logger|ids|resilience|pagination|database|cache|storage)\//,
    packages: ['hono'],
    reason: 'this module must stay free of the HTTP framework',
  },
  {
    paths: /^src\/common\/(?!database\/)/,
    packages: ['drizzle-orm', 'postgres', '@electric-sql/pglite'],
    reason: 'database drivers are used only by src/common/database and by feature models',
  },
]

const STATIC_IMPORT =
  /^[ \t]*(?:import|export)\s+(?:type\s+)?(?:[\w$]+(?:\s*,\s*)?)?(?:\*\s*(?:as\s+[\w$]+)?|\{[^}]*\})?\s*from\s*(['"])([^'"\n]+)\1/gm
const SIDE_EFFECT_IMPORT = /^[ \t]*import\s*(['"])([^'"\n]+)\1/gm
const DYNAMIC_IMPORT = /\bimport\(\s*(['"])([^'"\n]+)\1\s*\)/g

function argValue(flag: string): string | undefined {
  const args = process.argv.slice(2)
  const index = args.indexOf(flag)
  if (index >= 0) return args[index + 1]
  return args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1)
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

function collectFiles(root: string): string[] {
  const files: string[] = []

  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full)
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        files.push(toPosix(relative(root, full)))
      }
    }
  }

  for (const scanned of SCANNED_ROOTS) {
    const directory = join(root, scanned)
    if (existsSync(directory)) walk(directory)
  }
  return files.sort()
}

function lineOf(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

function readImports(text: string): ImportRef[] {
  const found = new Map<string, ImportRef>()

  for (const pattern of [STATIC_IMPORT, SIDE_EFFECT_IMPORT, DYNAMIC_IMPORT]) {
    for (const match of text.matchAll(pattern)) {
      const specifier = match[2]
      if (specifier === undefined) continue
      const line = lineOf(text, match.index ?? 0)
      found.set(`${line}:${specifier}`, { specifier, line })
    }
  }
  return [...found.values()]
}

function resolveSpecifier(
  root: string,
  fromFile: string,
  specifier: string,
): string | 'external' | undefined {
  let base: string
  if (specifier.startsWith('.')) {
    base = posix.normalize(posix.join(posix.dirname(fromFile), specifier))
  } else if (specifier.startsWith('@/')) {
    base = `src/${specifier.slice(2)}`
  } else if (specifier.startsWith('@test/')) {
    base = `test/${specifier.slice(6)}`
  } else {
    return 'external'
  }

  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = `${base}${suffix}`
    const full = join(root, candidate)
    if (existsSync(full) && statSync(full).isFile()) return candidate
  }
  return undefined
}

function packageName(specifier: string): string {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier)
}

/** The module directory a file belongs to: the innermost directory (under src) with an index.ts. */
function moduleOf(file: string, moduleDirs: ReadonlySet<string>): string | undefined {
  let directory = posix.dirname(file)
  while (directory !== 'src' && directory !== '.' && directory !== '') {
    if (moduleDirs.has(directory)) return directory
    directory = posix.dirname(directory)
  }
  return undefined
}

/** Layer key: src/common/<module>, src/api/<feature>, or src/api for files directly in src/api. */
function layerKey(file: string): string | undefined {
  const parts = file.split('/')
  if (parts[0] !== 'src') return undefined
  if (parts[1] === 'common' && parts.length > 3) return `src/common/${parts[2]}`
  if (parts[1] === 'api') return parts.length > 3 ? `src/api/${parts[2]}` : 'src/api'
  return undefined
}

function allowedLayers(key: string): readonly string[] | undefined {
  const fixed = LAYER_RULES[key]
  if (fixed !== undefined) return fixed
  if (key === 'src/api') return undefined
  if (key.startsWith('src/api/')) return API_ALLOWED_COMMON
  return undefined
}

function findCycles(graph: ReadonlyMap<string, readonly Edge[]>): string[][] {
  let counter = 0
  const index = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const components: string[][] = []

  const connect = (node: string): void => {
    index.set(node, counter)
    lowlink.set(node, counter)
    counter++
    stack.push(node)
    onStack.add(node)

    for (const edge of graph.get(node) ?? []) {
      if (!index.has(edge.to)) {
        connect(edge.to)
        lowlink.set(node, Math.min(lowlink.get(node) ?? 0, lowlink.get(edge.to) ?? 0))
      } else if (onStack.has(edge.to)) {
        lowlink.set(node, Math.min(lowlink.get(node) ?? 0, index.get(edge.to) ?? 0))
      }
    }

    if (lowlink.get(node) === index.get(node)) {
      const component: string[] = []
      let member: string | undefined
      do {
        member = stack.pop()
        if (member === undefined) break
        onStack.delete(member)
        component.push(member)
      } while (member !== node)
      if (component.length > 1) components.push(component.sort())
    }
  }

  for (const node of graph.keys()) if (!index.has(node)) connect(node)
  return components
}

/** One concrete cycle inside a component, for a readable report. */
function describeCycle(component: readonly string[], graph: ReadonlyMap<string, readonly Edge[]>) {
  const members = new Set(component)
  const start = component[0] ?? ''
  const path: string[] = [start]
  const visited = new Set<string>([start])

  const search = (node: string): boolean => {
    for (const edge of graph.get(node) ?? []) {
      if (!members.has(edge.to)) continue
      if (edge.to === start) return true
      if (visited.has(edge.to)) continue
      visited.add(edge.to)
      path.push(edge.to)
      if (search(edge.to)) return true
      path.pop()
    }
    return false
  }

  search(start)
  return [...path, start].join(' -> ')
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')
}

function check(root: string): { violations: Violation[]; fileCount: number; importCount: number } {
  const files = collectFiles(root)
  const fileSet = new Set(files)
  const moduleDirs = new Set(
    files
      .filter((file) => file.startsWith('src/') && file.endsWith('/index.ts'))
      .map((file) => posix.dirname(file))
      .filter((directory) => directory !== 'src'),
  )

  const violations: Violation[] = []
  const graph = new Map<string, Edge[]>()
  let importCount = 0

  const report = (file: string, line: number, rule: string, message: string): void => {
    violations.push({ file, line, rule, message })
  }

  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8')
    const edges: Edge[] = []
    graph.set(file, edges)

    for (const { specifier, line } of readImports(text)) {
      importCount++
      const target = resolveSpecifier(root, file, specifier)

      if (target === undefined) {
        report(file, line, 'unresolved-import', `"${specifier}" does not resolve to a file`)
        continue
      }

      if (target === 'external') {
        const name = packageName(specifier)
        for (const rule of FORBIDDEN_PACKAGES) {
          if (rule.paths.test(file) && rule.packages.includes(name)) {
            report(file, line, 'forbidden-package', `imports "${name}": ${rule.reason}`)
          }
        }
        continue
      }

      if (!fileSet.has(target) && !target.endsWith('.json')) continue
      edges.push({ to: target, line })

      if (file.startsWith('src/') && target.startsWith('test/')) {
        report(file, line, 'src-imports-test', `production code imports test code ("${specifier}")`)
      }

      const targetModule = moduleOf(target, moduleDirs)
      const sourceInsideTarget = targetModule !== undefined && file.startsWith(`${targetModule}/`)

      if (
        targetModule !== undefined &&
        !sourceInsideTarget &&
        target !== `${targetModule}/index.ts`
      ) {
        report(
          file,
          line,
          'barrel-only',
          `"${specifier}" reaches into ${targetModule}; import from "${targetModule.replace(/^src\//, '@/')}" instead`,
        )
      }

      if (target.endsWith('/index.ts') && file.startsWith(`${posix.dirname(target)}/`)) {
        report(
          file,
          line,
          'no-own-barrel',
          `"${specifier}" is the barrel of a module that contains this file; import the file directly to avoid cycles`,
        )
      }

      const sourceKey = layerKey(file)
      const targetKey = layerKey(target)
      if (sourceKey !== undefined && targetKey !== undefined && sourceKey !== targetKey) {
        const rootApi = sourceKey === 'src/api' && targetKey.startsWith('src/api/')
        const allowed = allowedLayers(sourceKey)
        if (allowed === undefined && sourceKey !== 'src/api') {
          report(file, line, 'layer-unknown', `${sourceKey} is not registered in LAYER_RULES`)
        } else if (!rootApi && !(allowed ?? API_ALLOWED_COMMON).includes(targetKey)) {
          report(
            file,
            line,
            'layer-direction',
            `${sourceKey} may not import ${targetKey} (allowed: ${(allowed ?? API_ALLOWED_COMMON).join(', ') || 'nothing'})`,
          )
        }
      }
    }

    if (
      file.startsWith('src/') &&
      file.endsWith('.model.ts') &&
      !file.includes('/infrastructure/')
    ) {
      report(
        file,
        1,
        'model-location',
        'table definitions (*.model.ts) belong in an infrastructure folder',
      )
    }

    if (file.startsWith('src/')) {
      text.split('\n').forEach((content, offset) => {
        if (isCommentLine(content)) return
        if (/\b(?:process\.env|Bun\.env|import\.meta\.env)\b/.test(content)) {
          if (!file.startsWith('src/common/config/')) {
            report(
              file,
              offset + 1,
              'env-access',
              'only src/common/config may read the environment',
            )
          }
        }
        if (/\bprocess\.exit\s*\(/.test(content) && file !== 'src/server.ts') {
          report(file, offset + 1, 'process-exit', 'only src/server.ts may terminate the process')
        }
      })
    }
  }

  for (const component of findCycles(graph)) {
    const first = component[0] ?? ''
    const members = new Set(component)
    const line = graph.get(first)?.find((edge) => members.has(edge.to))?.line ?? 1
    report(first, line, 'no-cycle', `import cycle: ${describeCycle(component, graph)}`)
  }

  return { violations, fileCount: files.length, importCount }
}

const root = resolve(argValue('--root') ?? process.cwd())
const { violations, fileCount, importCount } = check(root)

if (violations.length > 0) {
  const sorted = [...violations].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule),
  )
  for (const violation of sorted) {
    console.error(`${violation.file}:${violation.line}  [${violation.rule}]  ${violation.message}`)
  }
  console.error(`\nArchitecture check failed: ${violations.length} violation(s).`)
  process.exit(1)
}

console.log(`Architecture check passed (${fileCount} files, ${importCount} imports).`)
