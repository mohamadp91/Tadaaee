import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, PNG, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('media', () => {
  it('rejects a file that is not an image, whatever its header says', async () => {
    const text = new TextEncoder().encode('<script>alert(1)</script>')
    expect((await t.admin.upload(text)).status).toBe(415)
  })

  it('rejects a file over 5 MB', async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1)
    big.set(PNG)
    expect((await t.admin.upload(big)).status).toBe(413)
  })

  it('deletes an unused image', async () => {
    const { data } = await t.admin.upload(PNG)
    expect((await t.admin.send('DELETE', `/admin/media/${data.id}`)).status).toBe(204)
  })

  it('makes an image public only once published content uses it', async () => {
    const image = await t.admin.upload(PNG)
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
    const story = await t.admin.send('POST', '/admin/content', {
      slug: 'story',
      title: 'Story',
      authorId: author.data.id,
      postType: 'ravi',
      body: {
        version: 1,
        type: 'story',
        blocks: [{ type: 'image', mediaId: image.data.id, alt: 'alt' }],
      },
    })
    expect(story.status).toBe(201)
    expect((await t.visit(`/media/${image.data.id}`)).status).toBe(404)

    await t.admin.send('POST', `/admin/content/${story.data.id}/publish`)

    expect((await t.visit(`/media/${image.data.id}`)).status).toBe(200)
    expect((await t.admin.send('DELETE', `/admin/media/${image.data.id}`)).status).toBe(409)
  })
})
