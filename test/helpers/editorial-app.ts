import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createAdmin } from '@/api'
import { createLocalFileStorage, type FileStorage } from '@/common/storage'

import { openAppDatabase } from './app-database'
import { buildTestApp } from './build-test-app'

const ORIGIN = 'https://admin.example.com'
const PASSWORD = 'correct-horse-battery'

export async function startEditorialApp(configureStorage?: (storage: FileStorage) => FileStorage) {
  const database = await openAppDatabase({ engine: 'pglite', dataDir: undefined })
  const directory = await mkdtemp(join(tmpdir(), 'tadaee-test-'))
  await createAdmin(database.connection.db, {
    email: 'admin@example.com',
    password: PASSWORD,
    displayName: 'Admin',
  })
  const local = createLocalFileStorage({ directory })
  const app = buildTestApp({
    database: database.connection,
    storage: configureStorage ? configureStorage(local) : local,
    env: { CORS_ALLOWED_ORIGINS: ORIGIN },
  })

  async function read<T>(response: Response) {
    const text = await response.text()
    const data = text.startsWith('{') ? (JSON.parse(text) as { data: T }).data : undefined
    return { status: response.status, data: data as T }
  }

  async function signIn(email: string) {
    const response = await app.request('/api/v1/admin/auth/sign-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
    const body = (await response.json()) as { data: { csrfToken: string } }
    const headers = {
      origin: ORIGIN,
      'x-csrf-token': body.data.csrfToken,
      cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; '),
    }

    return {
      headers,
      async send<T = { id: string }>(method: string, path: string, json?: unknown) {
        return read<T>(
          await app.request(`/api/v1${path}`, {
            method,
            headers:
              json === undefined ? headers : { ...headers, 'content-type': 'application/json' },
            ...(json === undefined ? {} : { body: JSON.stringify(json) }),
          }),
        )
      },
      async upload(bytes: Uint8Array, contentType = 'image/png') {
        return read<{ id: string }>(
          await app.request('/api/v1/admin/media', {
            method: 'POST',
            headers: { ...headers, 'content-type': contentType },
            body: bytes,
          }),
        )
      },
    }
  }

  const admin = await signIn('admin@example.com')

  return {
    app,
    admin,
    async writer(name: string) {
      const email = `${name}@example.com`
      const { data } = await admin.send<{ user: { id: string } }>('POST', '/admin/users', {
        email,
        displayName: name,
        role: 'writer',
        password: PASSWORD,
      })
      return { ...(await signIn(email)), id: data.user.id }
    },
    async visit<T = unknown>(path: string) {
      return read<T>(await app.request(`/api/v1/public${path}`))
    },
    async close() {
      await database.destroy()
      await rm(directory, { recursive: true, force: true })
    },
  }
}

export type EditorialApp = Awaited<ReturnType<typeof startEditorialApp>>

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

export const poem = (slug: string, authorId: string, title = slug) => ({
  slug,
  title,
  authorId,
  postType: 'shabahang',
  body: { version: 1, type: 'poem', stanzas: [{ lines: ['سطر اول', 'سطر دوم'] }] },
})
