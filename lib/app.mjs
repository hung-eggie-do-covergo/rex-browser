import { dirname } from 'node:path'
import { renderBar, toUrl } from './bar.mjs'
import { bitwardenFolder, isBitwarden, VAULT_URL, WELCOME_URL } from './bitwarden.mjs'
import { Chrome, openIn } from './chrome.mjs'
import { InputParser } from './input.mjs'
import { keyEvents, textEvents } from './keys.mjs'
import { pngSize } from './png.mjs'
import { Screen } from './screen.mjs'

const MODES_ON = '\x1b[?1049h\x1b[?25l\x1b[2J\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[?1016h\x1b[?2004h'
const MODES_OFF = '\x1b_Ga=d,d=A,q=2\x1b\\\x1b[?2004l\x1b[?1016l\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?25h\x1b[?1049l'
const WHEEL_STEP = 40

/** Page and image sizes for a pane. Images are drawn at twice the page size, to stay sharp on a Retina screen. */
export function layoutFor(columns, lines, cell) {
  const cols = Math.max(1, columns), rows = Math.max(1, lines - 1)
  // Some terminals report cells in screen pixels, others in points.
  const perCell = cell.height >= 26 ? 1 : 2
  const imageWidth = cols * cell.width * perCell, imageHeight = rows * cell.height * perCell
  const width = Math.ceil(imageWidth / 2), height = Math.ceil(imageHeight / 2)
  return { cols, rows, width, height, imageWidth: width * 2, imageHeight, cell, scale: perCell / 2 }
}

export async function run({ url, profile, stats }) {
  const other = openIn(profile)
  if (other) {
    console.error(`rex-browser is already open. Press Ctrl+Q there, or if its tab is gone, run: kill ${other}`)
    process.exit(1)
  }
  const write = text => process.stdout.write(text)
  const screen = new Screen(write)
  const pages = []
  let cell = { width: 8, height: 16 }
  let layout = layoutFor(process.stdout.columns, process.stdout.rows, cell)
  let pixelMouse = false, zones = [], editing, dialog, message = 'Starting Chrome…'
  let nextFrame, drawing = false, askedAt = 0, inputAt = 0, delay = 0, bytes = 0, tap = ''
  let press = { at: 0, x: 0, y: 0, count: 0 }, held = false
  let stopping, vault = false

  const page = () => pages.at(-1)
  const send = (method, params, target = page()) =>
    target ? chrome.send(method, params, target.sessionId).catch(() => {}) : Promise.resolve()

  const bar = () => {
    const mouse = pixelMouse ? 'px' : 'cell'
    const result = renderBar({
      cols: layout.cols, vault, url: page()?.url, editing, dialog, message,
      stats: stats && ` ${tap && `tap ${tap} ${mouse} · `}${Math.ceil(bytes / 1024)} KB · ${delay} ms · cell ${cell.width}x${cell.height} `,
    })
    zones = result.zones
    write(result.text)
  }

  const stop = async (code = 0, reason) => {
    if (stopping) return
    stopping = true
    await chrome.close()
    restore()
    if (reason) console.error(reason)
    process.exit(code)
  }
  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    write(MODES_OFF)
    process.stdin.setRawMode(false)
  }
  // Only the place it failed: an error's message can quote page data.
  const crash = error => {
    const place = String(error?.stack).split('\n').filter(line => /^\s+at /.test(line)).slice(0, 4).join('\n')
    stop(1, `rex-browser stopped: ${error?.code ?? error?.name}\n${place}`)
  }
  process.on('uncaughtException', crash)
  process.on('unhandledRejection', crash)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop())
  process.on('exit', restore)
  process.stdout.on('error', () => stop(1))
  process.stdin.on('end', () => stop())

  const chrome = new Chrome(profile)
  chrome.onExit = () => {
    const reason = page() ? 'Chrome closed.' : 'Chrome did not start.'
    if (!stopping) stop(1, reason)
  }

  const drawFrames = async () => {
    if (drawing) return
    drawing = true
    while (nextFrame) {
      const frame = nextFrame
      nextFrame = undefined
      send('Page.screencastFrameAck', { sessionId: frame.number }, frame.page)
      if (frame.page !== page()) continue
      const png = Buffer.from(frame.data, 'base64'), { width, height } = pngSize(png)
      if (width !== layout.imageWidth || height < layout.imageHeight) {
        // From before a resize, or a new window that missed its size. Asking again settles both.
        if (Date.now() - askedAt > 500) { askedAt = Date.now(); show(page()) }
        continue
      }
      const sent = await screen.draw(png, layout)
      if (!sent) continue
      bytes = sent
      if (inputAt) delay = Date.now() - inputAt
      inputAt = 0
      if (stats) bar()
    }
    drawing = false
  }

  const show = async target => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: layout.width, height: layout.height, deviceScaleFactor: 2, mobile: false,
    }, target)
    await send('Page.stopScreencast', {}, target)
    await send('Page.startScreencast', { format: 'png' }, target)
  }

  const open = async (target, sessionId) => {
    const entry = { id: target.targetId, sessionId, url: target.url }
    const previous = page()
    pages.push(entry)
    dialog = undefined
    if (previous) send('Page.stopScreencast', {}, previous)
    await send('Page.enable', {}, entry)
    // It may have navigated before we could hear of it, and the bar must name the right site.
    const tree = await send('Page.getFrameTree', {}, entry)
    if (tree) entry.url = tree.frameTree.frame.url
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, entry)
    await show(entry)
    chrome.hide()
    bar()
  }

  const closed = sessionId => {
    const index = pages.findIndex(entry => entry.sessionId === sessionId)
    if (index < 0) return
    const wasShown = index === pages.length - 1
    pages.splice(index, 1)
    if (!wasShown || stopping) return
    dialog = undefined
    if (page()) { show(page()); chrome.hide() }
    else chrome.send('Target.createTarget', { url: 'about:blank' }).catch(() => {})
    bar()
  }

  const navigate = async address => {
    message = 'Loading…'
    bar()
    const target = page()
    const result = await send('Page.navigate', { url: address }, target)
    message = result?.errorText ? `Can't open it: ${result.errorText}` : ''
    bar()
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
      // Only the newest frame matters, but Chrome counts every one until it is acknowledged.
      if (nextFrame) send('Page.screencastFrameAck', { sessionId: nextFrame.number }, nextFrame.page)
      nextFrame = { page: source, number: params.sessionId, data: params.data }
      drawFrames()
    } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
      source.url = params.frame.unreachableUrl ?? params.frame.url
      // Bitwarden's welcome page, opened over the wanted page the first time it is loaded.
      if (source.url.startsWith(WELCOME_URL) && pages.length > 1) chrome.send('Target.closeTarget', { targetId: source.id }).catch(() => {})
      if (source === page()) { message = params.frame.unreachableUrl ? "Can't open this page" : ''; bar() }
    } else if (method === 'Page.javascriptDialogOpening') {
      if (params.type === 'beforeunload') send('Page.handleJavaScriptDialog', { accept: true }, source)
      else { dialog = { page: source, type: params.type, message: params.message }; bar() }
    } else if (method === 'Page.javascriptDialogClosed') {
      dialog = undefined
      bar()
    } else if (method === 'Inspector.targetCrashed') {
      message = 'The page crashed. Reload it.'
      bar()
    }
  }

  const goBack = async () => {
    const history = await send('Page.getNavigationHistory')
    // Bitwarden has its own back button, so ours returns to the site.
    const entry = !isBitwarden(page().url) && history?.entries[history.currentIndex - 1]
    if (entry) send('Page.navigateToHistoryEntry', { entryId: entry.id })
    // A link that opened a new tab: going back means leaving that tab.
    else if (pages.length > 1) chrome.send('Target.closeTarget', { targetId: page().id }).catch(() => {})
  }

  const act = action => {
    if (action === 'back') goBack()
    else if (action === 'reload') send('Page.reload')
    else if (action === 'vault' && isBitwarden(page()?.url ?? '')) return
    else if (action === 'vault') chrome.send('Target.createTarget', { url: VAULT_URL }).catch(() => {})
    else if (action === 'edit') { editing = ''; message = ''; bar() }
    else if (dialog) send('Page.handleJavaScriptDialog', { accept: action === 'accept' }, dialog.page)
  }

  const editKey = event => {
    if (event.type !== 'key') editing += event.text.replace(/[\r\n]/g, '')
    else if (event.key === 'Backspace') editing = [...editing].slice(0, -1).join('')
    else if (event.key === 'Escape') editing = undefined
    else if (event.key === 'Enter') {
      const typed = editing, address = toUrl(typed)
      editing = undefined
      if (typed.trim() && address) return navigate(address)
      if (typed.trim()) message = 'Not a web address'
    }
    bar()
  }

  const type = event => {
    if (event.type === 'key' && event.modifiers === 2) {
      if (event.key === 'q') return stop()
      if (event.key === 'l') return act('edit')
      if (event.key === 'r') return act('reload')
    }
    if (editing !== undefined) return editKey(event)
    if (dialog) {
      if (event.key === 'Enter') act('accept')
      else if (event.key === 'Escape') act('dismiss')
      return
    }
    inputAt ||= Date.now()
    if (event.type === 'paste') return send('Input.insertText', { text: event.text.replace(/\r\n?/g, '\n') })
    for (const [method, params] of event.type === 'text' ? textEvents(event.text) : keyEvents(event)) send(method, params)
  }

  // While Chrome handles one move or scroll, later ones add up instead of queueing.
  let moving = false, queued
  const moveSoon = async params => {
    if (queued?.type === params.type && params.type === 'mouseWheel') {
      params.deltaX += queued.deltaX
      params.deltaY += queued.deltaY
    }
    queued = params
    if (moving) return
    moving = true
    while (queued) {
      const next = queued
      queued = undefined
      await send('Input.dispatchMouseEvent', next)
    }
    moving = false
  }

  const mouse = event => {
    const col = pixelMouse ? event.x / cell.width : event.x - 0.5
    const row = pixelMouse ? event.y / cell.height : event.y - 0.5
    if (row < 1 && !held) {
      if (event.action === 'press') act(zones.find(zone => col >= zone.from && col < zone.to)?.action)
      return
    }
    if (dialog) return
    if (editing !== undefined && event.action === 'press') { editing = undefined; bar() }
    const x = Math.min(layout.width - 1, col * cell.width * layout.scale)
    const y = Math.max(0, Math.min(layout.height - 1, (row - 1) * cell.height * layout.scale))
    const { button, modifiers } = event
    if (event.action === 'wheel') {
      inputAt ||= Date.now()
      return moveSoon({ type: 'mouseWheel', x, y, modifiers, deltaX: event.dx * WHEEL_STEP, deltaY: event.dy * WHEEL_STEP })
    }
    if (event.action === 'move') {
      if (held) moveSoon({ type: 'mouseMoved', x, y, modifiers, button, buttons: 1 })
      return
    }
    if (event.action === 'press') {
      const again = Date.now() - press.at < 400 && Math.hypot(x - press.x, y - press.y) < 12
      press = { at: Date.now(), x, y, count: again ? press.count + 1 : 1 }
      held = true
      tap = `${event.x},${event.y}`
      inputAt ||= Date.now()
      send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers })
    } else held = false
    send('Input.dispatchMouseEvent', {
      type: event.action === 'press' ? 'mousePressed' : 'mouseReleased', x, y, modifiers, button, clickCount: press.count,
    })
  }

  let resizing
  const resize = () => {
    clearTimeout(resizing)
    resizing = setTimeout(async () => {
      layout = layoutFor(process.stdout.columns, process.stdout.rows, cell)
      screen.reset()
      write('\x1b[2J')
      bar()
      if (!page()) return
      await show(page())
      // The iPad keyboard shrinks the pane, and can hide the field being typed in.
      send('Runtime.evaluate', { expression: 'document.activeElement !== document.body && document.activeElement?.scrollIntoViewIfNeeded()' })
    }, 100)
  }

  const parser = new InputParser(event => {
    if (stopping) return
    if (event.type === 'mouse') mouse(event)
    else if (event.type === 'image') screen.acknowledge(event.id)
    else if (event.type === 'mode') { if (event.mode === 1016) pixelMouse = event.on }
    else if (event.type === 'cell') {
      if (!event.width || !event.height || (event.width === cell.width && event.height === cell.height)) return
      cell = { width: event.width, height: event.height }
      resize()
    } else type(event)
  })

  process.stdin.setRawMode(true)
  process.stdin.on('data', data => parser.push(data))
  process.stdout.on('resize', () => { write('\x1b[16t'); resize() })
  write(MODES_ON + '\x1b[?1016$p\x1b[16t')
  bar()

  await chrome.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
  await chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }).catch(() => {})
  const extension = bitwardenFolder(dirname(profile))
  if (extension) vault = await chrome.send('Extensions.loadUnpacked', { path: extension }).then(() => true, () => false)
  if (stopping) return
  message = ''
  if (url !== 'about:blank') navigate(url)
  else act('edit')
}
