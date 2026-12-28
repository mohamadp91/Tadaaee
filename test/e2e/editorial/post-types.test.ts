import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('post types', () => {
  it('enforces the poem rule, filters and counts', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
    const draft = poem('verse', author.data.id)

    const wrong = await t.admin.send('POST', '/admin/content', { ...draft, postType: 'ravi' })
    expect(wrong.status).toBe(409)

    const item = await t.admin.send('POST', '/admin/content', draft)
    await t.admin.send('POST', `/admin/content/${item.data.id}/publish`)

    const list = await t.visit<{ items: { postType: string }[] }>('/content?postType=shabahang')
    expect(list.data.items.map((entry) => entry.postType)).toEqual(['shabahang'])

    const counts = await t.visit<{ postType: string; count: number }[]>('/post-types')
    expect(counts.data).toHaveLength(9)
    expect(counts.data).toContainEqual({ postType: 'shabahang', count: 1 })
    expect(counts.data).toContainEqual({ postType: 'ravi', count: 0 })
  })
})
