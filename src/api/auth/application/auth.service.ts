import type { AuditRecorder } from '@/common/audit'
import { RateLimitedError, UnauthenticatedError } from '@/common/errors'
import type { Principal } from '@/common/http'
import { generateId } from '@/common/ids'
import { generateToken, hashToken } from '@/common/security'

import type { AuthRepository } from '../infrastructure/auth.repository'
import { createAttemptLimiter } from './attempt-limiter'

export const ACCESS_TTL_SECONDS = 15 * 60
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

type SessionRow = NonNullable<Awaited<ReturnType<AuthRepository['findSession']>>>

const isLive = (row: SessionRow) =>
  row.active && row.revokedAt === null && row.expiresAt.getTime() > Date.now()

const newRefreshToken = (sessionId: string) => `${sessionId}.${generateToken()}`

const publicUser = (row: { email: string; displayName: string; role: SessionRow['role'] }) => ({
  email: row.email,
  displayName: row.displayName,
  role: row.role,
})

export function createAuthService(repository: AuthRepository, audit: AuditRecorder) {
  const limiter = createAttemptLimiter()
  let dummyHash: Promise<string> | undefined

  return {
    async signIn(email: string, password: string, requestId: string) {
      const key = hashToken(email)
      if (!limiter.take(key)) throw new RateLimitedError()

      const user = await repository.findUserByEmail(email)
      dummyHash ??= Bun.password.hash(generateToken(), 'argon2id')
      const matches = await Bun.password.verify(password, user?.passwordHash ?? (await dummyHash))

      if (!user?.active || !matches) {
        await audit.record({ actorId: user?.id ?? null, action: 'auth.signIn.failed', requestId })
        throw new UnauthenticatedError({
          code: 'INVALID_CREDENTIALS',
          messageKey: 'errors.invalidCredentials',
        })
      }
      limiter.reset(key)

      const sessionId = generateId()
      const refreshToken = newRefreshToken(sessionId)
      await repository.createSession(
        {
          id: sessionId,
          userId: user.id,
          expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
          tokenHash: hashToken(refreshToken),
        },
        (tx) => audit.record({ actorId: user.id, action: 'auth.signIn.succeeded', requestId }, tx),
      )

      return {
        principal: { userId: user.id, sessionId, role: user.role },
        refreshToken,
        user: publicUser(user),
      }
    },

    async refresh(token: string, requestId: string) {
      const row = await repository.findRefreshToken(hashToken(token))
      if (!row || !isLive(row)) throw new UnauthenticatedError()

      const refreshToken = newRefreshToken(row.sessionId)
      const rotated = await repository.rotateRefreshToken(
        row.tokenId,
        row.sessionId,
        hashToken(refreshToken),
      )
      if (!rotated) {
        await repository.revokeSession(row.sessionId, (tx) =>
          audit.record({ actorId: row.userId, action: 'auth.refresh.reused', requestId }, tx),
        )
        throw new UnauthenticatedError()
      }

      return {
        principal: { userId: row.userId, sessionId: row.sessionId, role: row.role },
        refreshToken,
        user: publicUser(row),
      }
    },

    async authenticate(sessionId: string) {
      const row = await repository.findSession(sessionId)
      if (!row || !isLive(row)) return undefined
      const principal: Principal = { userId: row.userId, sessionId, role: row.role }
      return { principal, user: publicUser(row) }
    },

    async logout(principal: Principal, requestId: string) {
      await repository.revokeSession(principal.sessionId, (tx) =>
        audit.record({ actorId: principal.userId, action: 'auth.logout', requestId }, tx),
      )
    },
  }
}

export type AuthService = ReturnType<typeof createAuthService>
