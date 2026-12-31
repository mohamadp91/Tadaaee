import type { AuditRecorder } from '@/common/audit'
import { ConflictError, NotFoundError, UnauthenticatedError } from '@/common/errors'
import type { Principal, Role } from '@/common/http'

import type { UserRepository } from '../infrastructure/user.repository'

const validatePassword = (password: string) => {
  if (password.length < 12 || password.length > 128) {
    throw new Error('The password must be 12 to 128 characters')
  }
}

export function createUserService(repository: UserRepository, audit: AuditRecorder) {
  return {
    list() {
      return repository.list()
    },

    async get(userId: string) {
      const user = await repository.findById(userId)
      if (!user) throw new NotFoundError({ code: 'USER_NOT_FOUND' })
      return user
    },

    async create(
      input: { email: string; password: string; displayName: string; role: Role } & {
        firstName?: string | null
        lastName?: string | null
        phone?: string | null
      },
      actorId: string,
      requestId: string,
    ) {
      validatePassword(input.password)
      const user = await repository.create(
        {
          email: input.email,
          passwordHash: await Bun.password.hash(input.password, 'argon2id'),
          displayName: input.displayName,
          role: input.role,
          ...(input.firstName !== undefined && { firstName: input.firstName }),
          ...(input.lastName !== undefined && { lastName: input.lastName }),
          ...(input.phone !== undefined && { phone: input.phone }),
        },
        (tx) => audit.record({ actorId, action: 'users.created', requestId }, tx),
      )
      return user
    },

    async update(
      userId: string,
      changes: {
        displayName?: string
        role?: Role
        active?: boolean
        firstName?: string | null
        lastName?: string | null
        phone?: string | null
      },
      actorId: string,
      requestId: string,
    ) {
      const result = await repository.update(userId, changes, (tx) =>
        audit.record({ actorId, action: 'users.updated', requestId }, tx),
      )
      if (result === undefined) throw new NotFoundError({ code: 'USER_NOT_FOUND' })
      if (result === 'last-admin') throw new ConflictError({ code: 'LAST_ACTIVE_ADMIN' })
      return result
    },

    async resetPassword(userId: string, password: string, actorId: string, requestId: string) {
      validatePassword(password)
      await this.get(userId)
      await repository.updatePassword(userId, await Bun.password.hash(password, 'argon2id'), (tx) =>
        audit.record({ actorId, action: 'users.passwordReset', requestId }, tx),
      )
    },

    async updateProfile(
      actor: Principal,
      changes: {
        firstName?: string | null
        lastName?: string | null
        phone?: string | null
        displayName?: string
      },
      requestId: string,
    ) {
      return this.update(actor.userId, changes, actor.userId, requestId)
    },

    async changePassword(
      principal: Principal,
      currentPassword: string,
      password: string,
      requestId: string,
    ) {
      validatePassword(password)
      const row = await repository.findCredentials(principal.userId)
      if (!row || !(await Bun.password.verify(currentPassword, row.passwordHash))) {
        throw new UnauthenticatedError({
          code: 'INVALID_CREDENTIALS',
          messageKey: 'errors.invalidCredentials',
        })
      }
      await repository.updatePassword(
        principal.userId,
        await Bun.password.hash(password, 'argon2id'),
        (tx) =>
          audit.record(
            { actorId: principal.userId, action: 'profile.passwordChanged', requestId },
            tx,
          ),
      )
    },
  }
}

export type UserService = ReturnType<typeof createUserService>
