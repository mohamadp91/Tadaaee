import { z } from 'zod'

import type { Body } from './body'

export const POST_TYPES = [
  'shabzi',
  'ravi',
  'daricheh',
  'hezartu',
  'panjareh',
  'qafaseh',
  'shabahang',
  'karaneh',
  'others',
] as const

export type PostType = (typeof POST_TYPES)[number]

export const postTypeSchema = z.enum(POST_TYPES)

export const matchesBody = (postType: PostType, bodyType: Body['type']): boolean =>
  (postType === 'shabahang') === (bodyType === 'poem')
