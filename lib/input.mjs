import { StringDecoder } from 'node:string_decoder'

const PASTE_END = '\x1b[201~'
const LETTERS = { A: 'ArrowUp', B: 'ArrowDown', C: 'ArrowRight', D: 'ArrowLeft', H: 'Home', F: 'End' }
const NUMBERS = { 1: 'Home', 3: 'Delete', 4: 'End', 5: 'PageUp', 6: 'PageDown', 7: 'Home', 8: 'End' }

/** Turns terminal input into events: key, text, paste, mouse, image, cell and mode. */
export class InputParser {
  #decoder = new StringDecoder('utf8')
  #buffer = ''
  #timer
  #emit

  constructor(emit) { this.#emit = emit }

  push(data) {
    clearTimeout(this.#timer)
    this.#buffer += this.#decoder.write(data)
    while (this.#buffer && this.#next());
    // A lone Escape looks like the start of a sequence until nothing follows it.
    if (this.#buffer === '\x1b') this.#timer = setTimeout(() => {
      this.#buffer = ''
      this.#emit({ type: 'key', key: 'Escape', modifiers: 0 })
    }, 50)
  }

  #take(length) { this.#buffer = this.#buffer.slice(length) }

  #next() {
    const text = this.#buffer
    if (text[0] !== '\x1b') return this.#plain(text)
    if (text.length === 1) return false
    if (text[1] === '[') return this.#csi(text)
    if ('_P]'.includes(text[1])) {
      const end = text.indexOf('\x1b\\')
      if (end < 0) return false
      const image = /^\x1b_Gi=(\d+)/.exec(text)
      if (image) this.#emit({ type: 'image', id: Number(image[1]) })
      this.#take(end + 2)
      return true
    }
    if (text[1] === 'O') {
      if (text.length < 3) return false
      if (LETTERS[text[2]]) this.#emit({ type: 'key', key: LETTERS[text[2]], modifiers: 0 })
      this.#take(3)
      return true
    }
    if (text[1] === '\x1b') {
      this.#emit({ type: 'key', key: 'Escape', modifiers: 0 })
      this.#take(1)
      return true
    }
    const char = String.fromCodePoint(text.codePointAt(1))
    if (char === '\x7f') this.#emit({ type: 'key', key: 'Backspace', modifiers: 1 })
    this.#take(1 + char.length)
    return true
  }

  #csi(text) {
    if (text.startsWith('\x1b[200~')) {
      const end = text.indexOf(PASTE_END)
      if (end < 0) return false
      this.#emit({ type: 'paste', text: text.slice(6, end) })
      this.#take(end + PASTE_END.length)
      return true
    }
    const match = /^\x1b\[([<?>]?)([\d;:]*)([ -/]*)([@-~])/.exec(text)
    if (!match) {
      if (/^\x1b\[[<?>]?[\d;:]*[ -/]*$/.test(text)) return false
      this.#take(2)
      return true
    }
    this.#take(match[0].length)
    const [, prefix, list, middle, final] = match
    const args = list.split(';').map(Number)
    if (prefix === '<') this.#mouse(args, final === 'M')
    else if (prefix === '?' && middle === '$') this.#emit({ type: 'mode', mode: args[0], on: args[1] === 1 })
    else if (final === 't' && args[0] === 6) this.#emit({ type: 'cell', height: args[1], width: args[2] })
    else if (final === 'Z') this.#emit({ type: 'key', key: 'Tab', modifiers: 8 })
    else {
      const key = final === '~' ? NUMBERS[args[0]] : LETTERS[final]
      if (key) this.#emit({ type: 'key', key, modifiers: chromeModifiers((args[1] || 1) - 1) })
    }
    return true
  }

  #mouse([code, x, y], down) {
    const modifiers = chromeModifiers((code >> 2) & 7)
    const button = ['left', 'middle', 'right', 'none'][code & 3]
    const wheel = code & 64
    const action = wheel ? 'wheel' : code & 32 ? 'move' : down ? 'press' : 'release'
    const event = { type: 'mouse', action, x, y, button, modifiers }
    if (wheel) Object.assign(event, { dx: [0, 0, -1, 1][code & 3], dy: [-1, 1, 0, 0][code & 3] })
    this.#emit(event)
  }

  #plain(text) {
    const run = /^[^\x00-\x1f\x7f]+/.exec(text)
    if (run) {
      this.#emit({ type: 'text', text: run[0] })
      this.#take(run[0].length)
      return true
    }
    const code = text.charCodeAt(0)
    this.#take(1)
    if (code === 13) this.#emit({ type: 'key', key: 'Enter', modifiers: 0 })
    else if (code === 9) this.#emit({ type: 'key', key: 'Tab', modifiers: 0 })
    else if (code === 127 || code === 8) this.#emit({ type: 'key', key: 'Backspace', modifiers: 0 })
    else if (code > 0 && code < 27) this.#emit({ type: 'key', key: String.fromCharCode(code + 96), modifiers: 2 })
    return true
  }
}

// Terminals count Shift 1, Alt 2, Ctrl 4. Chrome counts Alt 1, Ctrl 2, Shift 8.
const chromeModifiers = bits => (bits & 1 ? 8 : 0) | (bits & 2 ? 1 : 0) | (bits & 4 ? 2 : 0)
