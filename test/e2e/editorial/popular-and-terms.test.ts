import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

const rate = (slug: string, score: number) =>
  t.app.request(`/api/v1/public/content/${slug}/rating`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ score }),
  })

describe('popular content and terms', () => {
  it('ranks by ratings and exposes terms', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
    const tag = await t.admin.send('POST', '/admin/tags', { slug: 'spring', name: 'Spring' })
    const ids: Record<string, string> = {}
    for (const slug of ['single', 'many', 'unrated']) {
      const item = await t.admin.send('POST', '/admin/content', poem(slug, author.data.id))
      ids[slug] = item.data.id
      await t.admin.send('POST', `/admin/content/${item.data.id}/publish`)
    }
    await t.admin.send('PUT', `/admin/content/${ids.many}/terms`, { termIds: [tag.data.id] })

    await rate('single', 5)
    for (let i = 0; i < 3; i++) await rate('many', 4)

    const popular = await t.visit<{ slug: string; terms: { slug: string }[] }[]>('/popular')
    expect(popular.data.map((item) => item.slug)).toEqual(['many', 'single'])
    expect(popular.data[0]?.terms.map((term) => term.slug)).toEqual(['spring'])

    const admin = await t.admin.send<{ termIds: string[] }>('GET', `/admin/content/${ids.many}`)
    expect(admin.data.termIds).toEqual([tag.data.id])
  })
})
