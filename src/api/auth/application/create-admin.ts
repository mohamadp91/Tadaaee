import type { AuthRepository } from '../infrastructure/auth.repository'

export async function createAdminAccount(
  repository: AuthRepository,
  input: { email: string; password: string; displayName: string },
): Promise<void> {
  const email = input.email.trim().toLowerCase()
  if (!email.includes('@') || email.length > 254) throw new Error('A valid email is required')
  if (input.password.length < 12 || input.password.length > 128) {
    throw new Error('The password must be 12 to 128 characters')
  }
  if (await repository.findUserByEmail(email)) throw new Error('This account already exists')

  await repository.insertUser({
    email,
    displayName: input.displayName,
    role: 'admin',
    passwordHash: await Bun.password.hash(input.password, 'argon2id'),
  })
}
