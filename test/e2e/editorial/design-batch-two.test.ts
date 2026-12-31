import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, PNG, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('design fields, batch two', () => {
  it('saves profile names', async () => {
    await t.admin.send('PATCH', '/admin/profile', { firstName: 'Sara' })
    const profile = await t.admin.send<{ firstName: string }>('GET', '/admin/profile')
    expect(profile.data.firstName).toBe('Sara')
  })

  it('requires two lines per bayt, and lets an admin add and edit a comment', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
    const draft = poem('verse', author.data.id)
    const bad = {
      ...draft,
      body: { version: 1, type: 'poem', form: 'bayt', stanzas: [{ lines: ['one'] }] },
    }
    expect((await t.admin.send('POST', '/admin/content', bad)).status).toBeGreaterThanOrEqual(400)

    const item = await t.admin.send('POST', '/admin/content', draft)
    const comment = await t.admin.send('POST', '/admin/comments', {
      contentId: item.data.id,
      authorName: 'Editor',
      body: 'First',
    })
    expect(comment.status).toBe(201)
    const edited = await t.admin.send<{ body: string }>(
      'PATCH',
      `/admin/comments/${comment.data.id}`,
      { body: 'Second' },
    )
    expect(edited.data.body).toBe('Second')
  })

  it('makes a hero image public and protects it from deletion', async () => {
    const image = await t.admin.upload(PNG)
    await t.admin.send('PUT', '/admin/site-settings', {
      title: 'Tadaee',
      description: '',
      about: '',
      socialLinks: [],
      hero: { title: 'Hero', text: '', mediaId: image.data.id },
    })

    expect((await t.visit(`/media/${image.data.id}`)).status).toBe(200)
    expect((await t.admin.send('DELETE', `/admin/media/${image.data.id}`)).status).toBe(409)
  })
})
