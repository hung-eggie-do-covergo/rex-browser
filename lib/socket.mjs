import { createHash } from 'node:crypto'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX = 1 << 20

/** The server side of one WebSocket, enough for one page: text in, text and binary out. */
export function accept(request, socket, onText, onClose) {
  const key = createHash('sha1').update(request.headers['sec-websocket-key'] + GUID).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
  socket.setNoDelay(true)
  let buffer = Buffer.alloc(0), parts = []
  socket.on('data', data => {
    buffer = Buffer.concat([buffer, data])
    while (buffer.length >= 6) {
      let length = buffer[1] & 127, at = 2
      if (length === 126) { if (buffer.length < 8) return; length = buffer.readUInt16BE(2); at = 4 }
      if (length === 127) { if (buffer.length < 14) return; length = Number(buffer.readBigUInt64BE(2)); at = 10 }
      if (length > MAX || !(buffer[1] & 128)) return void socket.destroy()
      if (buffer.length < at + 4 + length) return
      const mask = buffer.subarray(at, at + 4), body = Buffer.from(buffer.subarray(at + 4, at + 4 + length))
      for (let i = 0; i < length; i++) body[i] ^= mask[i & 3]
      const final = buffer[0] & 128, code = buffer[0] & 15
      buffer = buffer.subarray(at + 4 + length)
      if (code === 8) return void socket.end()
      if (code > 1) continue
      parts.push(body)
      if (final) { const text = Buffer.concat(parts).toString(); parts = []; onText(text) }
    }
  })
  socket.on('error', () => {})
  socket.on('close', onClose)
  const send = data => {
    const code = typeof data === 'string' ? 1 : 2
    const body = Buffer.from(data), size = body.length
    const head = size < 126 ? Buffer.from([128 | code, size]) : size < 65536 ? Buffer.from([128 | code, 126, size >> 8, size & 255]) : Buffer.alloc(10)
    if (size >= 65536) { head[0] = 128 | code; head[1] = 127; head.writeUInt32BE(size, 6) }
    socket.write(head)
    socket.write(body)
  }
  /** 4000 tells the page that another one took its place, so it doesn't connect again. */
  return { send, close: () => socket.end(Buffer.from([136, 2, 4000 >> 8, 4000 & 255])) }
}
