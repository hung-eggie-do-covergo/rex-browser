import { decode, encodeRows, pngSize } from './png.mjs'

const CHUNK = 4096
const SYNC_ON = '\x1b[?2026h', SYNC_OFF = '\x1b[?2026l'

/**
 * Draws page frames below the address bar. A full image is the base; a small change is one patch over the rows
 * that differ from it, so at most two images are on screen.
 */
export class Screen {
  #write
  #base
  #patch
  #baseId = 1
  #patchId = 3
  #waiting = new Map()

  constructor(write) { this.#write = write }

  reset() {
    this.#base = this.#patch = undefined
    this.#write('\x1b_Ga=d,d=A,q=2\x1b\\')
  }

  /** Takes a frame of the layout's size. Resolves to the bytes sent, once the terminal has taken the image. */
  async draw(png, { cols, rows, imageHeight }) {
    const size = pngSize(png)
    const image = decode(png)
    const rowHeight = imageHeight / rows
    const changed = this.#base?.width === image.width && this.#base.imageHeight === imageHeight
      ? changedRows(this.#base, image, rows, rowHeight) : [0, rows]

    if (!changed) {
      if (this.#patch) this.#write(remove(this.#patch.id))
      this.#patch = undefined
      return 0
    }
    const [first, last] = changed
    if (last - first <= rows / 2) {
      const data = encodeRows(image, first * rowHeight, last * rowHeight)
      if (this.#patch?.data.equals(data) && this.#patch.first === first) return 0
      const id = this.#patchId ^= 7
      const old = this.#patch ? remove(this.#patch.id) : ''
      this.#patch = { id, data, first }
      return this.#show(id, data, first, cols, last - first, 1, old)
    }
    const data = size.height === imageHeight ? png : encodeRows(image, 0, imageHeight)
    const id = this.#baseId ^= 3
    const old = (this.#base ? remove(id ^ 3) : '') + (this.#patch ? remove(this.#patch.id) : '')
    this.#base = { width: image.width, stride: image.stride, pixels: image.pixels, imageHeight }
    this.#patch = undefined
    return this.#show(id, data, 0, cols, rows, 0, old)
  }

  #show(id, data, row, cols, rows, z, after) {
    const text = data.toString('base64')
    let out = `${SYNC_ON}\x1b[${row + 2};1H`
    for (let at = 0; at < text.length; at += CHUNK) {
      const more = at + CHUNK < text.length ? 1 : 0
      const head = at ? `m=${more}` : `a=T,f=100,i=${id},c=${cols},r=${rows},C=1,z=${z},m=${more}`
      out += `\x1b_G${head};${text.slice(at, at + CHUNK)}\x1b\\`
    }
    this.#write(out + after + SYNC_OFF)
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); this.#waiting.delete(id); resolve(text.length) }
      const timer = setTimeout(done, 2000)
      this.#waiting.set(id, done)
    })
  }

  acknowledge(id) { this.#waiting.get(id)?.() }
}

const remove = id => `\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`

function changedRows(before, after, rows, rowHeight) {
  const size = rowHeight * after.stride
  const differs = row => before.pixels.compare(after.pixels, row * size, (row + 1) * size, row * size, (row + 1) * size) !== 0
  let first = 0
  while (first < rows && !differs(first)) first++
  if (first === rows) return
  let last = rows
  while (!differs(last - 1)) last--
  return [first, last]
}
