import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

const search = async (q: string) => {
  const page = await t.visit<{ items: { slug: string }[] }>(`/search?q=${encodeURIComponent(q)}`)
  return page.data.items.map((item) => item.slug)
}

describe('search, team and site settings', () => {
  it('matches Persian spelling variants in published content only', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'c', name: 'C' })
    const published = await t.admin.send(
      'POST',
      '/admin/content',
      poem('book', author.data.id, 'کتاب می‌روم ۱۲'),
    )
    await t.admin.send('POST', '/admin/content', poem('hidden', author.data.id, 'کتاب پنهان'))
    await t.admin.send('POST', `/admin/content/${published.data.id}/publish`)

    for (const q of ['كتاب', 'میروم', 'می‌روم', 'می روم', '12']) {
      expect(await search(q)).toEqual(['book'])
    }
    expect(await search('%%')).toEqual([])
  })

  it('lists team members in order', async () => {
    for (const [slug, teamOrder] of [
      ['second', 2],
      ['first', 1],
    ] as const) {
      await t.admin.send('POST', '/admin/authors', {
        slug: `team-${slug}`,
        name: slug,
        teamTitle: 'Editor',
        teamOrder,
      })
    }
    const team = await t.visit<{ name: string }[]>('/team')

    expect(team.data.map((member) => member.name)).toEqual(['first', 'second'])
  })

  it('lets only an admin change site settings', async () => {
    const settings = { title: 'New', description: '', about: '', socialLinks: [] }
    const writer = await t.writer('settings')
    expect((await writer.send('PUT', '/admin/site-settings', settings)).status).toBe(403)

    const unsafe = { ...settings, socialLinks: [{ platform: 'x', url: 'javascript:alert(1)' }] }
    const rejected = await t.admin.send('PUT', '/admin/site-settings', unsafe)
    expect(rejected.status).toBeGreaterThanOrEqual(400)
    expect(rejected.status).toBeLessThan(500)

    expect((await t.admin.send('PUT', '/admin/site-settings', settings)).status).toBe(200)
    expect((await t.visit<{ title: string }>('/site')).data.title).toBe('New')
  })
})
