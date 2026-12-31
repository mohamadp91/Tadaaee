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
  footnote: z.string().min(1).max(1000).optional(),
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
  z.strictObject({
    type: z.literal('image'),
    mediaId: z.uuid(),
    alt: z.string().max(300),
    caption: z.string().max(500).optional(),
  }),
  z.strictObject({ type: z.literal('divider') }),
  z.strictObject({ type: z.literal('pullquote'), content: spans }),
  z.strictObject({
    type: z.literal('list'),
    ordered: z.boolean(),
    items: z.array(spans).min(1).max(100),
  }),
  ...(['audio', 'video', 'pdf'] as const).map((type) =>
    z.strictObject({ type: z.literal(type), mediaId: z.uuid() }),
  ),
])

const stanza = z.strictObject({ lines: z.array(z.string().min(1).max(500)).min(1).max(200) })

export const bodySchema = z.discriminatedUnion('type', [
  z.strictObject({
    version: z.literal(1),
    type: z.literal('story'),
    blocks: z.array(block).max(2000),
  }),
  z
    .strictObject({
      version: z.literal(1),
      type: z.literal('poem'),
      form: z.enum(['bayt', 'free']).optional(),
      stanzas: z.array(stanza).max(500),
    })
    .refine((body) => body.form !== 'bayt' || body.stanzas.every((s) => s.lines.length === 2), {
      message: 'Each bayt needs two lines',
      path: ['stanzas'],
    }),
])

export type Body = z.infer<typeof bodySchema>

// A story has text if any block is not a divider
export const hasText = (body: Body): boolean =>
  body.type === 'story'
    ? body.blocks.some((block) => block.type !== 'divider')
    : body.stanzas.length > 0

export const slugSchema = z
  .string()
  .normalize('NFC')
  .max(160)
  .regex(/^[\p{L}\p{M}\p{N}]+(?:[-\u200c][\p{L}\p{M}\p{N}]+)*$/u)

export const mediaRefsOf = (body: Body) =>
  body.type === 'story'
    ? body.blocks.flatMap((block) =>
        'mediaId' in block ? [{ id: block.mediaId, kind: block.type }] : [],
      )
    : []
