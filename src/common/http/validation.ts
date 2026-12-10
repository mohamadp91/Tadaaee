import { validator } from 'hono/validator'
import type { ValidationTargets } from 'hono'
import type { ZodError, ZodType } from 'zod'

import { type ErrorDetail, ValidationError } from '@/common/errors'
import type { MessageKey, MessageParams } from '@/common/i18n'

type ZodIssue = ZodError['issues'][number]

const MAX_DETAILS = 50

interface IssueDescription {
  readonly code: string
  readonly messageKey: MessageKey
  readonly params?: MessageParams
}

function describeIssue(issue: ZodIssue): IssueDescription {
  switch (issue.code) {
    case 'invalid_type':
      return { code: 'invalid_type', messageKey: 'errors.validationInvalidType' }
    case 'too_small':
      return {
        code: 'too_small',
        messageKey: 'errors.validationTooSmall',
        params: { minimum: String(issue.minimum) },
      }
    case 'too_big':
      return {
        code: 'too_big',
        messageKey: 'errors.validationTooBig',
        params: { maximum: String(issue.maximum) },
      }
    case 'invalid_format':
      return { code: 'invalid_format', messageKey: 'errors.validationInvalidFormat' }
    case 'invalid_value':
      return { code: 'invalid_value', messageKey: 'errors.validationInvalidValue' }
    case 'unrecognized_keys':
      return { code: 'unrecognized_keys', messageKey: 'errors.validationUnrecognizedKeys' }
    default:
      return { code: issue.code, messageKey: 'errors.validationInvalid' }
  }
}


export function zodIssuesToDetails(issues: readonly ZodIssue[]): ErrorDetail[] {
  return issues.slice(0, MAX_DETAILS).map((issue) => {
    const description = describeIssue(issue)
    return {
      field: issue.path.map(String).join('.'),
      code: description.code,
      messageKey: description.messageKey,
      ...(description.params === undefined ? {} : { params: description.params }),
    }
  })
}

export function validate<Target extends keyof ValidationTargets, Schema extends ZodType>(
  target: Target,
  schema: Schema,
) {
  return validator(target, (value) => {
    const result = schema.safeParse(value)
    if (!result.success) throw new ValidationError(zodIssuesToDetails(result.error.issues))
    return result.data
  })
}
