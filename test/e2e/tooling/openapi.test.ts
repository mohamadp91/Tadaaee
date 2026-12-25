import { describe, expect, it } from 'bun:test'

import { buildTestApp } from '@test/helpers/build-test-app'

describe('OpenAPI document', () => {
  it('lists exactly the routes the application serves', async () => {
    const served = buildTestApp()
      .app.routes.filter((r) => r.method !== 'ALL' && !r.path.includes('__test'))
      .map((r) => `${r.method} ${r.path.replace('/api/v1', '').replace(/:(\w+)/g, '{$1}')}`)
    const document = Bun.YAML.parse(await Bun.file('docs/api/openapi.yaml').text()) as {
      paths: Record<string, Record<string, unknown>>
    }
    const documented = Object.entries(document.paths).flatMap(([path, operations]) =>
      Object.keys(operations)
        .filter((key) => key !== 'parameters')
        .map((method) => `${method.toUpperCase()} ${path}`),
    )
    expect([...new Set(served)].sort()).toEqual(documented.sort())
  })
})
