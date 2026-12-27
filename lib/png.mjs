import { crc32, deflateSync, inflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export const pngSize = png => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

/** Decodes an 8-bit RGB or RGBA image, and keeps the filtered rows so that a slice needs no new filtering. */
export function decode(png) {
  const { width, height } = pngSize(png)
  const type = png[25]
  const bpp = type === 6 ? 4 : type === 2 ? 3 : 0
  if (!bpp || png[24] !== 8 || png[28]) throw new Error('Unsupported image')
  const data = []
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at)
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length))
    at += length + 12
  }
  const filtered = inflateSync(Buffer.concat(data))
  const stride = width * bpp
  const pixels = Buffer.allocUnsafe(stride * height)
  for (let y = 0; y < height; y++) unfilter(filtered, y * (stride + 1), pixels, y * stride, stride, bpp, y > 0)
  return { width, height, type, stride, filtered, pixels }
}

function unfilter(src, from, dst, to, stride, bpp, hasUp) {
  const filter = src[from++]
  if (filter === 0) return void src.copy(dst, to, from, from + stride)
  for (let i = 0; i < stride; i++) {
    const left = i >= bpp ? dst[to + i - bpp] : 0
    const up = hasUp ? dst[to + i - stride] : 0
    let guess
    if (filter === 1) guess = left
    else if (filter === 2) guess = up
    else if (filter === 3) guess = (left + up) >> 1
    else {
      const corner = hasUp && i >= bpp ? dst[to + i - stride - bpp] : 0
      const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner)
      guess = a <= b && a <= c ? left : b <= c ? up : corner
    }
    dst[to + i] = src[from + i] + guess
  }
}

/** Encodes rows top to bottom (exclusive) of a decoded image. */
export function encodeRows({ width, type, stride, filtered, pixels }, top, bottom) {
  const rows = Buffer.from(filtered.subarray(top * (stride + 1), bottom * (stride + 1)))
  // Other rows only refer to the row above them, which is still there.
  rows[0] = 0
  pixels.copy(rows, 1, top * stride, (top + 1) * stride)
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, type, 0, 0, 0])
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(bottom - top, 4)
  return Buffer.concat([
    SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0)),
  ])
}

function chunk(name, data) {
  const out = Buffer.alloc(data.length + 12)
  out.writeUInt32BE(data.length, 0)
  out.write(name, 4, 'latin1')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8)
  return out
}
