import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname } from 'node:path'
import { siteOf, toUrl } from './bar.mjs'
import { bitwardenFolder, isBitwarden, VAULT_URL, WELCOME_URL } from './bitwarden.mjs'
import { Chrome, openIn } from './chrome.mjs'
import { keyEvents, textEvents } from './keys.mjs'
import { accept } from './socket.mjs'

const PAGE = readFileSync(new URL('viewer.html', import.meta.url))
const FIELDS = `[...document.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable=true]')]
  .filter(e => !['checkbox','radio','button','submit','reset','file','image','range','color','hidden'].includes(e.type) && !e.disabled)
  .map(e => e.getBoundingClientRect()).filter(r => r.width && r.bottom > 0 && r.top < innerHeight).slice(0, 60)
  .map(r => [r.left, r.top, r.right, r.bottom].map(Math.round))`

/** Starts Chrome and a page on loopback that shows it. Resolves to the link, which holds a one-time secret. */
export async function runWeb({ url, profile }) {
  const other = openIn(profile)
  if (other) {
    console.error(`rex-browser is already open. Quit it there, or run: kill ${other}`)
    process.exit(1)
  }
  const chrome = new Chrome(profile), pages = []
  let viewer, size = { width: 1000, height: 700 }, vault = false, dialog, stopping, waiting = 0
  const page = () => pages.at(-1)
  const send = (method, params, target = page()) => target ? chrome.send(method, params, target.sessionId).catch(() => {}) : Promise.resolve()
  const tell = message => viewer?.send(JSON.stringify(message))

  const stop = async code => {
    if (stopping) return
    stopping = true
    await chrome.close()
    process.exit(code)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0))
  // An error's message can quote page data, so only its kind is shown.
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, error => { console.error(`Stopped: ${error?.code ?? error?.name}`); stop(1) })
  chrome.onExit = () => { if (!stopping) { console.error('Chrome closed.'); process.exit(1) } }

  const status = () => {
    if (!page()) return
    const { host, secure } = siteOf(page().url)
    tell({ site: host, secure, vault })
  }
  let looking
  const findFields = () => {
    clearTimeout(looking)
    looking = setTimeout(async () => {
      const found = await send('Runtime.evaluate', { expression: FIELDS, returnByValue: true })
      if (Array.isArray(found?.result?.value)) tell({ fields: found.result.value })
    }, 80)
  }
  const show = async target => {
    await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: false }, target)
    await send('Page.stopScreencast', {}, target)
    waiting = 0
    if (viewer) await send('Page.startScreencast', { format: 'jpeg', quality: 80 }, target)
    findFields()
  }
  const open = async (info, sessionId) => {
    const entry = { id: info.targetId, sessionId, url: info.url }, previous = page()
    pages.push(entry)
    if (previous) send('Page.stopScreencast', {}, previous)
    await send('Page.enable', {}, entry)
    const tree = await send('Page.getFrameTree', {}, entry)
    if (tree) entry.url = tree.frameTree.frame.url
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, entry)
    await show(entry)
    chrome.hide()
    status()
  }
  const closed = sessionId => {
    const index = pages.findIndex(entry => entry.sessionId === sessionId)
    if (index < 0 || stopping) return
    const shown = index === pages.length - 1
    pages.splice(index, 1)
    if (!shown) return
    if (page()) { show(page()); chrome.hide(); status() }
    else chrome.send('Target.createTarget', { url: 'about:blank' }).catch(() => {})
  }

  chrome.onEvent = (method, params, sessionId) => {
    if (method === 'Target.attachedToTarget') {
      // Popups never load when attached without this pause and resume.
      chrome.send('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {})
      if (params.targetInfo.type === 'page') open(params.targetInfo, params.sessionId)
      return
    }
    if (method === 'Target.detachedFromTarget') return closed(params.sessionId)
    const source = pages.find(entry => entry.sessionId === sessionId)
    if (!source) return
    if (method === 'Page.screencastFrame') {
      const done = () => send('Page.screencastFrameAck', { sessionId: params.sessionId }, source)
      if (source !== page() || !viewer) return done()
      viewer.send(Buffer.from(params.data, 'base64'))
      findFields()
      // Two frames on the way at most, so a slow link drops frames and never falls behind.
      if (++waiting < 2) done()
      else source.held = done
    } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
      source.url = params.frame.unreachableUrl ?? params.frame.url
      if (source.url.startsWith(WELCOME_URL) && pages.length > 1) chrome.send('Target.closeTarget', { targetId: source.id }).catch(() => {})
      if (source === page()) status()
    } else if (method === 'Page.javascriptDialogOpening') {
      dialog = source
      if (params.type === 'beforeunload' || !viewer) send('Page.handleJavaScriptDialog', { accept: params.type === 'beforeunload' }, source)
      else tell({ dialog: { type: params.type, message: params.message } })
    }
  }

  let scrolling = false, rest
  const scroll = async wheel => {
    if (rest) { wheel.deltaX += rest.deltaX; wheel.deltaY += rest.deltaY }
    rest = wheel
    if (scrolling) return
    scrolling = true
    while (rest) { const next = rest; rest = undefined; await send('Input.dispatchMouseEvent', next) }
    scrolling = false
  }
  const mouse = (type, { x, y }) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 })
  const actions = {
    size({ width, height }) {
      size = { width: Math.min(4000, Math.max(200, width)), height: Math.min(4000, Math.max(100, height)) }
      show(page())
    },
    painted() {
      waiting = Math.max(0, waiting - 1)
      const target = page(), held = target?.held
      if (held) { target.held = undefined; held() }
    },
    tap(at) { send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y }); mouse('mousePressed', at); mouse('mouseReleased', at) },
    press(at) { send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y }); mouse('mousePressed', at) },
    drag(at) { mouse('mouseMoved', at) },
    release(at) { mouse('mouseReleased', at) },
    scroll({ x, y, dx, dy }) { scroll({ type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy }) },
    text({ text }) {
      for (const [method, params] of text.length > 20 ? [['Input.insertText', { text }]] : textEvents(text)) send(method, params)
    },
    key(event) { for (const [method, params] of keyEvents(event)) send(method, params) },
    reload() { send('Page.reload') },
    vault() { if (!isBitwarden(page()?.url ?? '')) chrome.send('Target.createTarget', { url: VAULT_URL }).catch(() => {}) },
    go({ url: typed }) { const address = toUrl(typed); if (address) send('Page.navigate', { url: address }) },
    answer({ accept: yes }) { send('Page.handleJavaScriptDialog', { accept: yes }, dialog) },
    async back() {
      const history = await send('Page.getNavigationHistory')
      const entry = !isBitwarden(page().url) && history?.entries[history.currentIndex - 1]
      if (entry) send('Page.navigateToHistoryEntry', { entryId: entry.id })
      else if (pages.length > 1) chrome.send('Target.closeTarget', { targetId: page().id }).catch(() => {})
    },
  }

  const secret = randomBytes(24).toString('base64url'), path = Buffer.from(`/${secret}`)
  const allowed = request => {
    const given = Buffer.from(request.url), { hostname } = new URL(`http://${request.headers.host ?? 'none'}`)
    return ['localhost', '127.0.0.1'].includes(hostname) && given.length === path.length && timingSafeEqual(given, path)
  }
  const server = createServer((request, response) => {
    if (!allowed(request)) return response.writeHead(404).end()
    response.writeHead(200, {
      'content-type': 'text/html', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
    }).end(PAGE)
  })
  server.on('upgrade', (request, socket) => {
    if (!allowed(request) || request.headers.origin !== `http://${request.headers.host}`) return socket.destroy()
    viewer?.close()
    const mine = accept(request, socket, text => {
      if (viewer !== mine) return
      let message
      try { message = JSON.parse(text) } catch { return }
      if (Object.hasOwn(actions, message?.type) && page()) actions[message.type](message)
    }, () => { if (viewer === mine) { viewer = undefined; send('Page.stopScreencast') } })
    viewer = mine
    status()
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))

  await chrome.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
  await chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  const extension = bitwardenFolder(dirname(profile))
  if (extension) vault = await chrome.send('Extensions.loadUnpacked', { path: extension }).then(() => true, () => false)
  if (url !== 'about:blank') send('Page.navigate', { url })
  return `http://localhost:${server.address().port}${path}`
}
