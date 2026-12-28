import { connect } from 'node:net'
import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { accept } from './socket.mjs'

const PORT = 5900, IDLE = 300_000
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
export const FILES = {
  '/screen': ['text/html', read('screen.html').replace('USER', userInfo().username.replace(/[^\w.-]/g, ''))],
  '/novnc.js': ['text/javascript', read('novnc.js')],
}

/** Whether Screen Sharing is on. */
export const isShared = () => new Promise(resolve => {
  const socket = connect(PORT, '127.0.0.1', () => { socket.destroy(); resolve(true) }).on('error', () => resolve(false))
})

/** Joins one viewer to this Mac's own Screen Sharing, which asks for the sign-in. Nothing that passes is kept. Returns what closes it. */
export function mirror(request, socket) {
  const screen = connect(PORT, '127.0.0.1').setNoDelay(true)
  let used = Date.now()
  const close = () => { clearInterval(watch); screen.destroy(); socket.destroy() }
  const watch = setInterval(() => { if (Date.now() - used > IDLE) close() }, 5000)
  const viewer = accept(request, socket, data => {
    // Key and pointer messages, as asking for the next picture isn't use.
    if (data[0] === 4 || data[0] === 5) used = Date.now()
    screen.write(data)
  }, close)
  screen.on('data', data => {
    viewer.send(data)
    if (socket.writableNeedDrain) { screen.pause(); socket.once('drain', () => screen.resume()) }
  }).on('error', close).on('close', close)
  return close
}
