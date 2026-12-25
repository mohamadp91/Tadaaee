import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('writer access and taxonomy', () => {
  it('keeps writers to their own content and author profile', async () => {
    const first = await t.writer('first')
    const second = await t.writer('second')
    const author = await t.admin.send('POST', '/admin/authors', {
      slug: 'first',
      name: 'First',
      userId: first.id,
    })
    const item = await first.send('POST', '/admin/content', poem('mine', author.data.id))
    const path = `/admin/content/${item.data.id}`
    expect(item.status).toBe(201)

    expect((await second.send('GET', path)).status).toBe(404)
    expect((await second.send('POST', `${path}/publish`)).status).toBe(404)
    const borrowed = poem('theirs', author.data.id)
    expect((await second.send('POST', '/admin/content', borrowed)).status).toBe(403)

    expect((await first.send('POST', `${path}/publish`)).status).toBe(200)
    expect((await first.send('DELETE', path)).status).toBe(403)
    const category = { slug: 'x', name: 'X' }
    expect((await first.send('POST', '/admin/categories', category)).status).toBe(403)
  })

  it('filters public content by tag', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'b', name: 'B' })
    const tag = await t.admin.send('POST', '/admin/tags', { slug: 'بهار', name: 'بهار' })
    for (const slug of ['tagged', 'untagged']) {
      const item = await t.admin.send('POST', '/admin/content', poem(slug, author.data.id))
      if (slug === 'tagged') {
        await t.admin.send('PUT', `/admin/content/${item.data.id}/terms`, {
          termIds: [tag.data.id],
        })
      }
      await t.admin.send('POST', `/admin/content/${item.data.id}/publish`)
    }

    const page = await t.visit<{ items: { slug: string }[] }>(
      `/content?tag=${encodeURIComponent('بهار')}`,
    )

    expect(page.data.items.map((item) => item.slug)).toEqual(['tagged'])
  })
})
