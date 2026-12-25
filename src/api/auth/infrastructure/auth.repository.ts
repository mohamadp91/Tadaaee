import { and, eq, isNotNull, isNull, lte, or } from 'drizzle-orm'

import { type Database, runInTransaction, type Transaction } from '@/common/database'
import type { Role } from '@/common/http'

import { refreshTokens, sessions, users } from './auth.model'

type AfterWrite = (tx: Transaction) => Promise<void>

const sessionFields = {
  sessionId: sessions.id,
  expiresAt: sessions.expiresAt,
  revokedAt: sessions.revokedAt,
  userId: users.id,
  email: users.email,
  displayName: users.displayName,
  role: users.role,
  active: users.active,
}

export function createAuthRepository(db: Database) {
  return {
    async deleteDeadSessions(now: Date): Promise<number> {
      const deleted = await db
        .delete(sessions)
        .where(or(lte(sessions.expiresAt, now), isNotNull(sessions.revokedAt)))
        .returning({ id: sessions.id })
      return deleted.length
    },

    async findUserByEmail(email: string) {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
      return user
    },

    async insertUser(user: {
      email: string
      passwordHash: string
      displayName: string
      role: Role
    }) {
      await db.insert(users).values(user)
    },

    async createSession(
      session: { id: string; userId: string; expiresAt: Date; tokenHash: string },
      after: AfterWrite,
    ) {
      await runInTransaction(db, async (tx) => {
        const { tokenHash, ...values } = session
        await tx.insert(sessions).values(values)
        await tx.insert(refreshTokens).values({ sessionId: session.id, tokenHash })
        await after(tx)
      })
    },

    async findSession(sessionId: string) {
      const [row] = await db
        .select(sessionFields)
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(eq(sessions.id, sessionId))
        .limit(1)
      return row
    },

    async findRefreshToken(tokenHash: string) {
      const [row] = await db
        .select({ ...sessionFields, tokenId: refreshTokens.id })
        .from(refreshTokens)
        .innerJoin(sessions, eq(sessions.id, refreshTokens.sessionId))
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1)
      return row
    },

    rotateRefreshToken(tokenId: string, sessionId: string, nextHash: string): Promise<boolean> {
      return runInTransaction(db, async (tx) => {
        const consumed = await tx
          .update(refreshTokens)
          .set({ usedAt: new Date() })
          .where(and(eq(refreshTokens.id, tokenId), isNull(refreshTokens.usedAt)))
          .returning({ id: refreshTokens.id })
        if (consumed.length === 0) return false
        await tx.insert(refreshTokens).values({ sessionId, tokenHash: nextHash })
        return true
      })
    },

    async revokeSession(sessionId: string, after: AfterWrite) {
      await runInTransaction(db, async (tx) => {
        await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId))
        await after(tx)
      })
    },
  }
}

export type AuthRepository = ReturnType<typeof createAuthRepository>
