import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
let contentPath: string
beforeAll(async () => {
  t = await startEditorialApp()
  const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
  const item = await t.admin.send('POST', '/admin/content', poem('open', author.data.id))
  await t.admin.send('POST', '/admin/content', poem('draft', author.data.id))
  contentPath = `/admin/content/${item.data.id}`
  await t.admin.send('POST', `${contentPath}/publish`)
})
afterAll(() => t.close())

const write = (method: string, path: string, body: unknown, cookie = '') =>
  t.app.request(`/api/v1/public/content/${path}`, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
const comment = { authorName: 'Reader', body: 'Lovely' }
const visible = async () =>
  (await t.visit<{ items: unknown[] }>('/content/open/comments')).data.items.length

describe('community', () => {
  it('shows a comment only after approval', async () => {
    expect((await write('POST', 'open/comments', comment)).status).toBe(201)
    expect(await visible()).toBe(0)
    const queue = await t.admin.send<{ items: { id: string }[] }>('GET', '/admin/comments')
    await t.admin.send('PATCH', `/admin/comments/${queue.data.items[0]?.id}`, {
      status: 'approved',
    })
    expect(await visible()).toBe(1)
  })
  it('keeps one rating per browser', async () => {
    const first = await write('PUT', 'open/rating', { score: 2 })
    const cookie = first.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    const second = await write('PUT', 'open/rating', { score: 5 }, cookie)
    const body = (await second.json()) as { data: { count: number; average: number } }
    expect(body.data).toMatchObject({ count: 1, average: 5 })
    expect((await write('PUT', 'open/rating', { score: 6 }, cookie)).status).toBeLessThan(500)
  })
  it('closes moderation to writers', async () => {
    const writer = await t.writer('moderation')
    expect((await writer.send('GET', '/admin/comments')).status).toBe(403)
  })
  it('hides drafts', async () => {
    expect((await write('POST', 'draft/comments', comment)).status).toBe(404)
  })
  it('limits repeated comments from one client', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 6; i++)
      statuses.push((await write('POST', 'open/comments', comment)).status)
    expect(statuses.at(-1)).toBe(429)
  })
})
