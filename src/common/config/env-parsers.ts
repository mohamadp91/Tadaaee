import { z } from 'zod'

export const MIB = 1024 * 1024

export const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,10}$/, 'must be a whole number')
    .transform(Number)
    .pipe(z.number().min(min, `must be at least ${min}`).max(max, `must be at most ${max}`))

export const booleanFlag = z
  .string()
  .refine((value) => value === 'true' || value === 'false', 'must be "true" or "false"')
  .transform((value) => value === 'true')

export const filePath = z.string().min(1).max(4096)

export type ReportIssue = (variable: string, message: string) => void
