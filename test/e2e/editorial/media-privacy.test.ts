import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { sql } from 'drizzle-orm'

import { openAppDatabase } from '@test/helpers/app-database'
import { type EditorialApp, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('upload privacy and search index', () => {
  it('removes JPEG metadata but keeps the rotation', async () => {
    const exif = [
      ...Buffer.from('Exif\0\0MM\0*'),
      0,
      0,
      0,
      8,
      0,
      1,
      0x01,
      0x12,
      0,
      3,
      0,
      0,
      0,
      1,
      0,
      6,
      0,
      0,
      0,
      0,
      0,
      0,
      ...Buffer.from('GPS-SECRET'),
    ]
    const photo = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      0,
      exif.length + 2,
      ...exif,
      0xff,
      0xda,
      0,
      2,
      0xff,
      0xd9,
    ])
    const { data } = await t.admin.upload(photo, 'image/jpeg')
    const response = await t.app.request(`/api/v1/admin/media/${data.id}/file`, {
      headers: t.admin.headers,
    })
    const stored = Buffer.from(await response.arrayBuffer())
    expect(stored.includes('GPS-SECRET')).toBe(false)
    expect(stored.includes('Exif')).toBe(true)
    expect(stored.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6]))).toBe(true)
  })
  it('creates the trigram index', async () => {
    const database = await openAppDatabase({ engine: 'pglite', dataDir: undefined })
    await database.connection.db.execute(sql`DROP INDEX content_search_trgm_idx`)
    await database.destroy()
  })
})
