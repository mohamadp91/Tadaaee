const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

const join = (parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts))

function orientationOf(payload: Uint8Array): number | undefined {
  if (ascii(payload, 0, 4) !== 'Exif') return undefined
  const tiff = payload.subarray(6)
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  try {
    const little = ascii(tiff, 0, 2) === 'II'
    const directory = view.getUint32(4, little)
    const count = view.getUint16(directory, little)
    for (let i = 0; i < count; i++) {
      const entry = directory + 2 + i * 12
      if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little)
    }
  } catch {
    return undefined
  }
  return undefined
}

const orientationSegment = (value: number) =>
  new Uint8Array([
    0xff,
    0xe1,
    0x00,
    0x22,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00,
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    value,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ])

function jpeg(bytes: Uint8Array) {
  const parts = [bytes.subarray(0, 2)]
  let at = 2
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0
    if (marker === 0xda) {
      parts.push(bytes.subarray(at))
      break
    }
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)
    const end = at + 2 + length
    if (length < 2 || end > bytes.length) break
    if (marker === 0xe1) {
      const orientation = orientationOf(bytes.subarray(at + 4, end))
      if (orientation && orientation >= 2 && orientation <= 8)
        parts.push(orientationSegment(orientation))
    } else if (marker !== 0xed && marker !== 0xfe) {
      parts.push(bytes.subarray(at, end))
    }
    at = end
  }
  return join(parts)
}

function png(bytes: Uint8Array) {
  const drop = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'])
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts = [bytes.subarray(0, 8)]
  let at = 8
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at)
    if (end > bytes.length) break
    if (!drop.has(ascii(bytes, at + 4, at + 8))) parts.push(bytes.subarray(at, end))
    at = end
  }
  return join(parts)
}

function webp(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts = [bytes.slice(0, 12)]
  let at = 12
  while (at + 8 <= bytes.length) {
    const size = view.getUint32(at + 4, true)
    const end = at + 8 + size + (size % 2)
    if (end > bytes.length) break
    const type = ascii(bytes, at, at + 4)
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = bytes.slice(at, end)
      if (type === 'VP8X') chunk[8] = (chunk[8] ?? 0) & ~0x0c
      parts.push(chunk)
    }
    at = end
  }
  const result = join(parts)
  new DataView(result.buffer).setUint32(4, result.length - 8, true)
  return result
}

export function stripMetadata(bytes: Uint8Array, extension: 'jpg' | 'png' | 'webp') {
  return { jpg: jpeg, png, webp }[extension](bytes)
}
