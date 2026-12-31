import { EventEmitter } from 'node:events'
import { accept } from '../lib/socket.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { brief, reading } from '../lib/agents.mjs'
import { layoutFor } from '../lib/app.mjs'
import { renderBar, siteOf, toUrl } from '../lib/bar.mjs'
import { InputParser } from '../lib/input.mjs'
import { keyEvents, textEvents } from '../lib/keys.mjs'
import { decode, encodeRows } from '../lib/png.mjs'
import { Screen } from '../lib/screen.mjs'
import { isTurn } from '../lib/queue.mjs'

function png(width, height, bpp, filterOf, pixelAt) {
  const stride = width * bpp
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) for (let i = 0; i < stride; i++) raw[y * stride + i] = pixelAt(y, i)
  const rows = []
  for (let y = 0; y < height; y++) {
    const filter = filterOf(y), row = Buffer.alloc(stride + 1)
    row[0] = filter
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? raw[y * stride + i - bpp] : 0
      const b = y ? raw[(y - 1) * stride + i] : 0
      const c = y && i >= bpp ? raw[(y - 1) * stride + i - bpp] : 0
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      row[i + 1] = raw[y * stride + i] - [0, a, b, (a + b) >> 1, paeth][filter]
    }
    rows.push(row)
  }
  const chunk = (name, data) => {
    const out = Buffer.alloc(data.length + 12)
    out.writeUInt32BE(data.length); out.write(name, 4); data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, -4)), data.length + 8)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = bpp === 4 ? 6 : 2
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
  return { file, raw }
}
const noise = (y, i) => (y * 31 + i * 17 + (y * i) % 13) & 255

test('png: every filter decodes, and any slice keeps its pixels', () => {
  for (const bpp of [3, 4]) {
    const { file, raw } = png(9, 20, bpp, y => y % 5, noise)
    const image = decode(file)
    assert.deepEqual(image.pixels, raw)
    for (let top = 0; top < 19; top++) {
      assert.deepEqual(decode(encodeRows(image, top, 20)).pixels, raw.subarray(top * 9 * bpp))
    }
  }
})

function parse(...chunks) {
  const events = [], parser = new InputParser(event => events.push(event))
  for (const chunk of chunks) parser.push(Buffer.from(chunk))
  return events
}

test('input: a sequence split anywhere gives the same events', () => {
  const all = Buffer.from('aé\x1b[<0;120;45M\x1b[<65;1;2M\x1b[A\x1b[1;2C\x1b_Gi=3;OK\x1b\\\x1b[200~p\x1b[Aé\n\x1b[201~\x1b[6;34;17t\x1b[?1016;1$y\r')
  const whole = parse(all).filter(event => event.type !== 'text')
  assert.deepEqual(whole.map(event => event.type), ['mouse', 'mouse', 'key', 'key', 'image', 'paste', 'cell', 'mode', 'key'])
  assert.equal(whole[5].text, 'p\x1b[Aé\n')
  assert.equal(whole[3].modifiers, 8)
  for (let cut = 1; cut < all.length; cut++) {
    const events = parse(all.subarray(0, cut), all.subarray(cut))
    assert.deepEqual(events.filter(event => event.type !== 'text'), whole)
    assert.equal(events.filter(event => event.type === 'text').map(event => event.text).join(''), 'aé')
  }
})

test('input: a lone Escape is a key', async () => {
  const events = parse('\x1b')
  assert.equal(events.length, 0)
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.equal(events[0].key, 'Escape')
})

test('address: only web pages', () => {
  assert.equal(toUrl('example.com/a'), 'https://example.com/a')
  assert.equal(toUrl('localhost:3000'), 'http://localhost:3000/')
  assert.equal(toUrl('example.com:8443'), 'https://example.com:8443/')
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'data:text/html,x', 'two words', '']) {
    assert.equal(toUrl(bad), undefined, bad)
  }
})

test('bar: shows the real host and keeps its end', () => {
  assert.equal(siteOf('https://user@evil.com/google.com').host, 'evil.com')
  assert.equal(siteOf('https://аpple.com/').host, 'xn--pple-43d.com')
  assert.equal(siteOf('http://example.com/').secure, false)
  const { text, zones } = renderBar({ cols: 40, url: `https://accounts.google.com.${'x'.repeat(50)}.evil.com/` })
  assert.match(text, /x\.evil\.com /)
  assert.doesNotMatch(text, /google/)
  assert.deepEqual(zones.map(zone => zone.action), ['back', 'reload', 'edit'])
  const extensions = [{ name: 'Some Extension', url: 'chrome-extension://x/popup.html' }]
  assert.equal(renderBar({ cols: 80, url: 'about:blank', extensions }).zones[2].action, extensions[0].url)
})

test('bar: page text cannot send terminal codes', () => {
  const { text } = renderBar({ cols: 60, dialog: { type: 'confirm', message: 'hi\x1b]52;c;eA==\x07\x9b31m' } })
  assert.doesNotMatch(text, /\x1b\]|\x07|\x9b/)
})

test('keys: a character is one press, and Enter submits', () => {
  assert.equal(textEvents('aB')[2][1].text, 'B')
  assert.deepEqual(textEvents('é'), [['Input.insertText', { text: 'é' }]])
  assert.equal(keyEvents({ key: 'Enter', modifiers: 0 })[0][1].text, '\r')
  assert.deepEqual(keyEvents({ key: 'z', modifiers: 2 }), [])
})

test('screen: a base and its patch always add up to the page', async () => {
  const cell = { width: 1, height: 2 }, layout = layoutFor(8, 11, cell)
  const { imageWidth: width, imageHeight: height } = layout
  const shown = new Map()
  let part = ''
  const screen = new Screen(out => {
    for (const [, head, data] of out.matchAll(/\x1b_G([^;\x1b]*);?([^\x1b]*)\x1b\\/g)) {
      const args = Object.fromEntries(head.split(',').map(pair => pair.split('=')))
      if (args.a === 'd') { shown.delete(args.i); continue }
      if (args.a) part = { ...args, row: Number(/\x1b\[(\d+);1H\x1b_Ga=T/.exec(out)[1]) - 2, data: '' }
      part.data += data
      if (args.m === '0') {
        shown.set(part.i, part)
        const id = Number(part.i)
        queueMicrotask(() => screen.acknowledge(id))
      }
    }
  })
  const visible = () => {
    const out = Buffer.alloc(width * height * 3)
    for (const { data, row, r } of [...shown.values()].sort((a, b) => a.z - b.z)) {
      const image = decode(Buffer.from(data, 'base64'))
      assert.equal(image.height, r * height / layout.rows)
      image.pixels.copy(out, row * height / layout.rows * image.stride)
    }
    return out
  }
  const changes = [[], [3], [3, 4], [3], [], [0, 39], [12], [39], []]
  for (const rows of changes) {
    const { file, raw } = png(width, height, 3, y => y % 5, (y, i) => noise(y, i) ^ (rows.includes(y) ? 255 : 0))
    await screen.draw(file, layout)
    assert.deepEqual(visible(), raw)
    assert.ok(shown.size <= 2)
  }
})

test('a long message from the page arrives whole, also in pieces', async () => {
  const socket = Object.assign(new EventEmitter(), { write() {}, setNoDelay() {}, destroy() { assert.fail('dropped') } }), text = 'picture '.repeat(20_000)
  const got = new Promise(resolve => accept({ headers: { 'sec-websocket-key': 'x' } }, socket, resolve, () => {}))
  const head = Buffer.alloc(14)
  head[0] = 129; head[1] = 255; head.writeBigUInt64BE(BigInt(text.length), 2)
  const message = Buffer.concat([head, Buffer.from(text)])
  for (const part of [message.subarray(0, 9), message.subarray(9, 70_000), message.subarray(70_000)]) socket.emit('data', part)
  // Not equal(): when it fails, working out the difference takes all the memory there is.
  assert.ok(String(await got) === text)
})

test('queue: the oldest goes first, and never on top of a person', () => {
  const one = (app, id, since, active = 0, opened = false) => ({ app, id, since, active, opened }), me = one('rex-browser', 'b', 2), now = 1_000_000
  const turn = (...others) => isTurn([me, ...others], me, now)
  assert.ok(turn())
  assert.ok(!turn(one('rex-dailies', 'a', 1)))
  assert.ok(turn(one('rex-dailies', 'a', 1, 0, true)))
  assert.ok(turn(one('rex-dailies', 'c', 3)))
  assert.ok(!turn(one('rex-dailies', 'c', 3, now - 59_000, true)))
  assert.ok(turn(one('rex-dailies', 'c', 3, now - 60_000, true)))
  assert.ok(!turn(one('rex-dailies', 'in-use', 0, now, true)))
  assert.ok(turn(one('rex-browser', 'in-use', 0, now, true)))
  // At the same time, the lower file name is first.
  assert.ok(turn(one('rex-dailies', 'a', 2)))
  assert.ok(!turn(one('rex-browser', 'a', 2)))
  // One that couldn't open waits for all the others.
  assert.ok(!isTurn([one('rex-dailies', 'c', 3)], { ...me, opened: true }, now))
})

test('long queries are cut from the addresses agents see', () => {
  assert.equal(brief('https://a.example/watch?v=abc#t'), 'https://a.example/watch?v=abc#t')
  assert.equal(brief(`https://a.example/login?state=${'x'.repeat(100)}`), 'https://a.example/login?…')
  assert.equal(brief(`https://a.example/#token=${'x'.repeat(100)}`), 'https://a.example/?…')
})

test('words stay as long as they take to say', () => {
  assert.equal(reading('One two three four five.'), 2800)
  assert.ok(reading('批准之前什么都不会发送') > 2000)
})
