import { and, asc, eq } from 'drizzle-orm'

import { type Database, runInTransaction, type Transaction } from '@/common/database'
import type { Role } from '@/common/http'

import { users } from './auth.model'

type AfterWrite = (tx: Transaction) => Promise<void>

const publicFields = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  firstName: users.firstName,
  lastName: users.lastName,
  phone: users.phone,
  role: users.role,
  active: users.active,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
}

export function createUserRepository(db: Database) {
  return {
    async list() {
      return db.select(publicFields).from(users).orderBy(asc(users.createdAt), asc(users.id))
    },

    async findById(userId: string) {
      const [user] = await db.select(publicFields).from(users).where(eq(users.id, userId)).limit(1)
      return user
    },

    async findCredentials(userId: string) {
      const [user] = await db
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      return user
    },

    async create(
      input: { email: string; passwordHash: string; displayName: string; role: Role } & {
        firstName?: string | null
        lastName?: string | null
        phone?: string | null
      },
      after: AfterWrite,
    ) {
      return runInTransaction(db, async (tx) => {
        const [user] = await tx.insert(users).values(input).returning(publicFields)
        if (user) await after(tx)
        return user
      })
    },

    async update(
      userId: string,
      changes: { displayName?: string; role?: Role; active?: boolean } & {
        firstName?: string | null
        lastName?: string | null
        phone?: string | null
      },
      after: AfterWrite,
    ) {
      return runInTransaction(db, async (tx) => {
        const [current] = await tx.select().from(users).where(eq(users.id, userId)).limit(1)
        if (!current) return undefined

        if (current.active && current.role === 'admin' && changes.active === false) {
          const activeAdmins = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.role, 'admin'), eq(users.active, true)))
            .orderBy(asc(users.id))
            .for('update')
          if (activeAdmins.length <= 1) return 'last-admin' as const
        }

        const [user] = await tx
          .update(users)
          .set(changes)
          .where(eq(users.id, userId))
          .returning(publicFields)
        if (user) await after(tx)
        return user
      })
    },

    async updatePassword(userId: string, passwordHash: string, after: AfterWrite) {
      await runInTransaction(db, async (tx) => {
        await tx.update(users).set({ passwordHash }).where(eq(users.id, userId))
        await after(tx)
      })
    },
  }
}

export type UserRepository = ReturnType<typeof createUserRepository>
