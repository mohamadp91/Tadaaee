import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import type { FileStorage } from '@/common/storage'
import { type EditorialApp, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
let storage: FileStorage
let key = ''

beforeAll(async () => {
  t = await startEditorialApp((local) => {
    storage = local
    return {
      ...local,
      createUploadUrl: async (next) => {
        key = next
        return 'https://storage.test/upload'
      },
    }
  })
})
afterAll(() => t.close())

async function upload(text: string) {
  const started = await t.admin.send('POST', '/admin/media/uploads', { kind: 'pdf', size: 20 })
  // Stands in for the browser's PUT to the provider.
  await storage.put({ key, body: new TextEncoder().encode(text), contentType: 'application/pdf' })
  return t.admin.send('POST', `/admin/media/uploads/${started.data.id}/complete`)
}

describe('large media', () => {
  it('accepts a real PDF and rejects a disguised file', async () => {
    expect((await upload('%PDF-1.7 test')).status).toBe(200)
    expect((await upload('<html></html>')).status).toBe(415)
  })
})
