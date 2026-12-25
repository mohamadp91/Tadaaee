import { z } from 'zod'

const span = z.strictObject({
  text: z.string().min(1).max(5000),
  marks: z
    .array(z.enum(['bold', 'italic']))
    .max(2)
    .optional(),
  href: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .optional(),
})
const spans = z.array(span).min(1).max(500)

const block = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('paragraph'), content: spans }),
  z.strictObject({ type: z.literal('quote'), content: spans }),
  z.strictObject({
    type: z.literal('heading'),
    level: z.union([z.literal(2), z.literal(3)]),
    content: spans,
  }),
])

const stanza = z.strictObject({ lines: z.array(z.string().min(1).max(500)).min(1).max(200) })

export const bodySchema = z.discriminatedUnion('type', [
  z.strictObject({
    version: z.literal(1),
    type: z.literal('story'),
    blocks: z.array(block).max(2000),
  }),
  z.strictObject({
    version: z.literal(1),
    type: z.literal('poem'),
    stanzas: z.array(stanza).max(500),
  }),
])

export type Body = z.infer<typeof bodySchema>

export const hasText = (body: Body): boolean =>
  body.type === 'story' ? body.blocks.length > 0 : body.stanzas.length > 0

export const slugSchema = z
  .string()
  .normalize('NFC')
  .max(160)
  .regex(/^[\p{L}\p{M}\p{N}]+(?:[-\u200c][\p{L}\p{M}\p{N}]+)*$/u)
