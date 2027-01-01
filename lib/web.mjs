import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { serveAgents } from './agents.mjs'
import { siteOf, toUrl } from './bar.mjs'
import { Chrome, openIn } from './chrome.mjs'
import { newFolder, record } from './capture.mjs'
import { closeForwards, isNamed, lastUsed, openBeside, openOn } from './rex.mjs'
import { applyUpdates, discard, download, findUpdates, installed, isExtension, isStore, keep, load, remove, STORE_URL, storeId, TAKE_BUTTONS } from './extensions.mjs'
import { keyEvents, textEvents } from './keys.mjs'
import { joinQueue } from './queue.mjs'
import { FILES, isShared, mirror } from './mirror.mjs'
import { accept } from './socket.mjs'
import { stepsAt } from './tldp.mjs'
import { addressOf, finish, passOn, policy } from './tools.mjs'

const picture = path => `data:image/svg+xml;base64,${readFileSync(new URL(path, import.meta.url), 'base64')}`
const STRIP = readFileSync(new URL('strip.js', import.meta.url), 'utf8')
const PAGE = readFileSync(new URL('viewer.html', import.meta.url), 'utf8').replace('STRIP', () => STRIP).replaceAll('LOGO', picture('../docs/logo.svg'))
  .replace('DAILIES', picture('rex-dailies.svg')).replace('RECORDER', picture('rex-recorder.svg'))
const PROMPTER = readFileSync(new URL('prompter.html', import.meta.url), 'utf8').replace('STRIP', () => STRIP)
const FIELDS = `[...document.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable=true]')]
  .filter(e => !['checkbox','radio','button','submit','reset','file','image','range','color','hidden'].includes(e.type) && !e.disabled)
  .map(e => e.getBoundingClientRect()).filter(r => r.width && r.bottom > 0 && r.top < innerHeight).slice(0, 60)
  .map(r => [r.left, r.top, r.right, r.bottom].map(Math.round))`

// What to send while the page moves, from sharp to light: the share of the full width, and the JPEG quality.
const LEVELS = [[1, 80], [.75, 70], [.5, 65], [.35, 55]]
// The levels each choice in the page's menu may use.
const PICTURES = { auto: [0, 3], sharp: [0, 0], smooth: [2, 3] }

/** Starts Chrome and a page on loopback that shows it. Resolves to the link, which holds a one-time secret. */
export async function runWeb({ url, profile, port, background }) {
  const other = openIn(profile)
  if (other) {
    console.error(`rex-browser is already open. Quit it there, or run: kill ${other}`)
    process.exit(1)
  }
  applyUpdates(profile)
  const chrome = new Chrome(profile, { port }), pages = []
  let film, folder, saved, viewer, shown, awake = false, link, agents, unmirror, away, returning, taken = false, ending, size = { width: 1280, height: 800, scale: 2 }, extensions = [], left = Date.now(), offer, version, dialog, stopping
  let ready = Promise.withResolvers(), level = 0, range = PICTURES.sharp, sharp = true, streak = 0, frameAt = 0, turn = 25, judged = 0, settling, onTheWay = []
  const queue = joinQueue(profile)
  // When a person last did something here, and whether they have the Mac's screen open, where we can't see what they do.
  let busyAt = 0, onScreen = 0, told, device = ''
  // The tab of another tool that is in front on the device, one to show as soon as it is there, and all there were.
  let fronted, wanted
  const known = new Set(), seen = () => !!viewer && awake && !fronted
  const listeners = new Map(), titles = new Map(), page = () => shown
  const send = (method, params, target = page()) => target ? chrome.send(method, params, target.sessionId).catch(() => {}) : Promise.resolve()
  const ask = (method, params, target) => chrome.send(method, params, target?.sessionId)
  const tell = message => viewer?.send(JSON.stringify(message))

  const stop = async code => {
    if (stopping) return
    stopping = true
    agents?.stop()
    queue.write([])
    film?.forget()
    if (folder) rmSync(folder, { recursive: true, force: true })
    // Rex may not answer, and that shouldn't hold up quitting.
    const closed = link && Promise.race([closeForwards(new URL(link).port).catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))])
    await Promise.all([chrome.close(), closed])
    process.exit(code)
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0))
  // An error's message can quote page data, so only its kind is shown.
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, error => { console.error(`Stopped: ${error?.code ?? error?.name}`); stop(1) })
  chrome.onExit = () => { if (!stopping) { console.error('Chrome closed.'); stop(1) } }

  const status = () => {
    if (away && !taken && !away.agent?.held?.screen) comeBack()
    if (!page()) return
    if (!taken && !page().agent?.held?.screen) unmirror?.()
    const { url, agent, loading } = page(), { host, secure } = siteOf(url), id = storeId(url)
    const own = isExtension(url) && extensions.find(extension => url.startsWith(`chrome-extension://${extension.id}/`))
    tell({
      site: own ? own.name : host, url: own ? '' : url, secure, loading: !!loading,
      own: taken, live: agents.live(false), tabs: pages.length, asking: agents.asking().length,
      store: id && (extensions.some(extension => extension.id === id) ? 'remove' : 'add'),
      recording: film && !film.ended ? 'mine' : !!agent?.recording && !agent.recording.ended,
      // One ask can be about several pages, so a person sees all of them.
      sites: agent?.held?.message && !agent.held.screen && !taken ? pages.filter(entry => entry.agent === agent).map(entry => ({ id: entry.id, site: siteOf(entry.wanted ?? entry.url).host, shown: entry === shown })) : [],
      agent: agent && { name: agent.name, held: !!agent.held, stage: !!agent.stage, pausing: agents.pausing(agent), scripted: !!agent.script, keeps: !!(agent.live || agent.voiced), message: agent.held?.message, screen: !!agent.held?.screen, terminal: !!agent.block,
        // With a script on another device its words stay away from here, as this page may be shared, unless who presents wants captions.
        card: agent.card && { ...agent.card, entry: undefined, line: undefined, ...agent.script && { stage: undefined, doing: undefined }, presented: !!agent.script, text: agent.script && !agent.script.captions ? undefined : agent.card.text, box: agent.card.entry === page() ? agent.card.box : undefined } },
    })
  }
  /** Tells the other tools what waits here and whether the person is busy, and the page what waits there. */
  const sync = () => {
    if (stopping) return
    const now = Date.now(), held = page()?.agent?.held, asked = held?.message && held
    if (asked && seen()) asked.opened = true
    // They may be fetching a code from somewhere else.
    // Nor does who watches a presentation touch anything.
    const active = onScreen || asked && seen() && now - busyAt < 300_000 || page()?.agent?.card && seen() ? now : busyAt
    queue.write(agents.asking().map(({ name, held: one }) => ({ id: one.id, title: one.message, from: name, since: one.since, active: one === asked ? active : 0, opened: one.opened })), !asked && now - active < 60_000 && active)
    const own = agents.asking().map(({ name, held: { id, message, since } }) => ({ app: 'rex-browser', id, title: message, from: name, since }))
    // What records along is a strip in the page, and not something that waits.
    const others = queue.others().filter(({ id }) => !agents.isLive(id)).map(one => ({ ...one, address: addressOf(one) }))
    for (const { app, id } of others) known.add(`${app}/${id}`)
    const waiting = [...others, ...own].sort((a, b) => a.since - b.since), text = JSON.stringify(waiting)
    if (text !== told) { told = text; tell({ waiting }) }
    const agent = page()?.agent, film = agent?.card?.film
    const review = typeof film === 'string' && seen() && !agent.held && others.find(({ app, title }) => app === 'rex-dailies' && title.includes(film))
    if (review) { agents.filmed(agent); tell({ show: { app: review.app, id: review.id } }) }
  }
  const named = ({ targetId, title }) => {
    if (titles.get(targetId) === title) return
    titles.set(targetId, title)
    status()
  }
  const showExtensions = () => tell({ extensions: extensions.filter(({ url }) => url).map(({ id, name, icon }) => ({ id, name, icon })) })
  const icons = new Map()
  /** The site's icon, fetched by Chrome without cookies, so the device never contacts the site. */
  const findIcon = async source => {
    const { url } = source
    if (!/^https?:/.test(url)) return
    const found = await send('Runtime.evaluate', { expression: `[...document.querySelectorAll('link[rel~=icon]')].map(e => e.href).at(-1) || new URL('/favicon.ico', location).href`, returnByValue: true }, source)
    const address = found?.result?.value
    if (typeof address !== 'string') return
    if (!icons.has(address)) icons.set(address, /^data:image\//.test(address) ? address : /^https?:/.test(address) ? await fetchIcon(address, source) : undefined)
    if (siteOf(url).host !== siteOf(source.url).host || source.icon === icons.get(address)) return
    source.icon = icons.get(address)
    status()
  }
  const fetchIcon = async (address, source) => {
    const { resource } = await send('Network.loadNetworkResource', { frameId: source.id, url: address, options: { disableCache: false, includeCredentials: false } }, source) ?? {}
    if (!resource?.stream) return
    const parts = []
    for (let size = 0; size < 200_000;) {
      const part = await send('IO.read', { handle: resource.stream }, source)
      if (!part) break
      const data = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8')
      parts.push(data)
      size += data.length
      if (part.eof) break
    }
    send('IO.close', { handle: resource.stream }, source)
    const body = Buffer.concat(parts), start = body.subarray(0, 300).toString('latin1')
    const type = start.startsWith('\x89PNG') ? 'png' : start.startsWith('\0\0\x01\0') ? 'x-icon' : start.startsWith('\xff\xd8') ? 'jpeg' : start.startsWith('GIF8') ? 'gif'
      : start.startsWith('RIFF') ? 'webp' : /<svg/i.test(start) ? 'svg+xml' : undefined
    if (type && resource.httpStatusCode === 200 && body.length < 200_000) return `data:image/${type};base64,${body.toString('base64')}`
  }
  let looking
  const findFields = () => {
    clearTimeout(looking)
    looking = setTimeout(async () => {
      const found = await send('Runtime.evaluate', { expression: FIELDS, returnByValue: true })
      if (Array.isArray(found?.result?.value)) tell({ fields: found.result.value })
    }, 80)
  }
  const cast = (target, at) => {
    const [share, quality] = LEVELS[at], width = Math.round(size.width * size.scale * share)
    sharp = at === 0
    judged = 0
    // Chrome ignores a new size while it is sending.
    send('Page.stopScreencast', {}, target)
    return send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: width, maxHeight: Math.ceil(width * size.height / size.width) }, target)
  }
  // Light pictures only while the page moves; a sharp one as soon as it rests.
  const pace = target => {
    const now = performance.now()
    streak = now - frameAt < 70 ? streak + 1 : 0
    frameAt = now
    if (streak > 3 && sharp && level) cast(target, level)
    clearTimeout(settling)
    settling = setTimeout(() => {
      streak = 0
      if (!sharp && target === page() && viewer) cast(target, 0)
    }, 150)
  }
  // Two pictures are on the way at a time, so 60 a second needs each one painted within 33 ms.
  const judge = ms => {
    turn += (ms - turn) * .2
    if (++judged < 8 || streak < 4) return
    const next = turn > 38 ? level + 1 : turn < 13 && judged > 40 ? level - 1 : level
    if (next === level || next < range[0] || next > range[1]) return
    level = next
    turn = 25
    cast(page(), level)
  }
  const show = async target => {
    await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: false }, target)
    if (viewer && !fronted) await cast(target, 0)
    findFields()
  }
  // A tab behind another in its window doesn't draw. Bringing it forward also shows the app on the host.
  const front = async entry => { await send('Page.bringToFront', {}, entry); chrome.hide() }
  const view = async entry => {
    // Until it is back, the page that a person has is the one to return to.
    if (!entry || entry === shown || away) return
    const previous = shown
    shown = entry
    if (previous) send('Page.stopScreencast', {}, previous)
    onTheWay = []
    await front(entry)
    await show(entry)
    status()
    ready.resolve()
  }
  /** Lets a person have this Chrome as a normal window on the Mac, on the same tabs, because some sites refuse one that is controlled. */
  const stepOut = () => {
    if (away) return chrome.show()
    if (returning || !/^https?:/.test(page().url)) return
    film?.forget()
    film = undefined
    // Only this page, as the window opened last would lie on top. The others open again afterwards.
    const others = pages.filter(entry => entry !== shown).map(({ id }) => chrome.send('Target.closeTarget', { targetId: id }).catch(() => {}))
    away = { agent: page().agent, out: Promise.all(others).then(() => chrome.restart(true)).then(() => chrome.show()) }
  }
  /** Takes it back, and gives each agent its tab again. */
  const comeBack = () => {
    const { out } = away
    away = undefined
    returning = (async () => {
      await out
      const real = ({ url }) => url && url !== 'about:blank', before = shown
      // Without those of agents that closed theirs meanwhile.
      const old = pages.splice(0).filter(entry => entry.agent ? entry.agent.tab : real(entry)).map(entry => ({ entry, current: entry.agent?.tab === entry }))
      shown = undefined
      ready = Promise.withResolvers()
      await chrome.restart(false)
      await begin()
      for (let left = 20; left && !pages.some(real); left--) await new Promise(resolve => setTimeout(resolve, 250))
      const found = pages.filter(real), same = part => found.find(({ url }) => part(url) === part(before.url))
      const signedIn = same(url => url) ?? same(url => siteOf(url).host) ?? found[0], blank = pages.filter(entry => !real(entry))
      let front = signedIn
      for (const { entry: { agent, url }, entry, current } of old) {
        const tab = entry === before && signedIn ? Object.assign(signedIn, { agent }) : await newTab(agent)
        if (tab !== signedIn && real(entry)) await send('Page.navigate', { url }, tab)
        if (current) agent.tab = tab
        if (entry === before) front = tab
      }
      for (const { id } of pages.length > blank.length ? blank : []) chrome.send('Target.closeTarget', { targetId: id }).catch(() => {})
      await view(agents.nextTab() ?? front ?? pages[0])
      status()
    })().finally(() => { returning = undefined })
  }
  /** Somebody who opened the Mac's screen by themselves and left would keep the agents out. */
  const endLater = () => {
    clearTimeout(ending)
    ending = setTimeout(() => { taken = false; status() }, 120_000)
  }
  const starting = []
  const newTab = async agent => {
    const made = new Promise(resolve => starting.push({ agent, resolve }))
    await chrome.send('Target.createTarget', { url: 'about:blank', newWindow: true, background: true })
    return made
  }
  const open = async (info, sessionId) => {
    const opener = pages.find(entry => entry.id === info.openerId)
    const start = !opener && ['', 'about:blank'].includes(info.url) ? starting.shift() : undefined
    const entry = { id: info.targetId, sessionId, url: info.url, agent: opener?.agent ?? start?.agent, from: opener ?? shown }
    pages.push(entry)
    await send('Page.enable', {}, entry)
    const tree = await send('Page.getFrameTree', {}, entry)
    if (tree) entry.url = tree.frameTree.frame.url
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, entry)
    await send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: false }, entry)
    // A popup can be gone already, and an agent would be stuck on it.
    if (!pages.includes(entry)) return start?.resolve(entry)
    if (entry.agent) agents.opened(entry)
    // What an agent opens by itself doesn't take a person away from the page they are on.
    if (!shown || !entry.agent || opener === shown) await view(entry)
    chrome.hide()
    status()
    start?.resolve(entry)
  }
  const closed = sessionId => {
    const index = pages.findIndex(entry => entry.sessionId === sessionId)
    if (index < 0 || stopping || away || returning && !shown) return
    const [entry] = pages.splice(index, 1)
    if (entry.agent) agents.closed(entry)
    if (entry !== shown) return status()
    shown = undefined
    if (pages.length) view(pages.includes(entry.from) ? entry.from : pages.at(-1))
    else chrome.send('Target.createTarget', { url: 'about:blank' }).catch(() => {})
  }

  chrome.onEvent = (method, params, sessionId) => {
    if (method === 'Target.attachedToTarget') {
      // Popups never load when attached without this pause and resume.
      chrome.send('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {})
      // A recording connects to a tab that is here already.
      if (params.targetInfo.type === 'page' && !pages.some(({ id }) => id === params.targetInfo.targetId)) open(params.targetInfo, params.sessionId)
      return
    }
    if (method === 'Target.detachedFromTarget') return closed(params.sessionId)
    if (method === 'Target.targetInfoChanged') return named(params.targetInfo)
    if (method === 'Target.targetDestroyed') return titles.delete(params.targetId)
    if (method.startsWith('Browser.download')) return agents.downloading(method, params)
    if (listeners.has(sessionId)) return listeners.get(sessionId)(method, params)
    const source = pages.find(entry => entry.sessionId === sessionId)
    if (!source) return
    if (method === 'Page.screencastFrame') {
      const done = () => send('Page.screencastFrameAck', { sessionId: params.sessionId }, source)
      if (source !== page() || !viewer) return done()
      pace(source)
      onTheWay.push(performance.now())
      source.picture = params.data
      viewer.send(Buffer.from(params.data, 'base64'))
      findFields()
      // Two frames on the way at most, so a slow link drops frames and never falls behind.
      if (onTheWay.length < 2) done()
      else source.held = done
    } else if ((method === 'Page.frameStartedLoading' || method === 'Page.frameStoppedLoading') && params.frameId === source.id) {
      source.loading = method === 'Page.frameStartedLoading'
      if (!source.loading) findIcon(source)
      // Chrome doesn't always report a title that came after the address.
      if (!source.loading) chrome.send('Target.getTargetInfo', { targetId: source.id }).then(({ targetInfo }) => named(targetInfo), () => {})
      if (source === page()) status()
    } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
      const url = params.frame.unreachableUrl ?? params.frame.url
      if (siteOf(url).host !== siteOf(source.url).host) source.icon = undefined
      source.url = url
      if (isStore(source.url)) {
        send('Runtime.addBinding', { name: 'rexBrowserStore' }, source)
        send('Runtime.evaluate', { expression: TAKE_BUTTONS }, source)
      } else if (source.store) send('Runtime.removeBinding', { name: 'rexBrowserStore' }, source)
      source.store = isStore(source.url)
      if (source === page()) status()
    } else if (method === 'Page.navigatedWithinDocument' && params.frameId === source.id) {
      source.url = params.url
      if (source === page()) status()
    } else if (method === 'Page.fileChooserOpened') {
      source.chooser?.(params)
    } else if (method === 'Runtime.bindingCalled') {
      if (source === page() && storeId(source.url)) actions.store()
    } else if (method === 'Page.javascriptDialogOpening') {
      dialog = source
      if (params.type !== 'beforeunload' && source.agent && !source.agent.held && !source.agent.byPerson) send('Page.handleJavaScriptDialog', { accept: agents.dialog(source.agent, params) }, source)
      else if (params.type === 'beforeunload' || !viewer || source !== page()) send('Page.handleJavaScriptDialog', { accept: params.type === 'beforeunload' }, source)
      else tell({ dialog: { type: params.type, message: params.message, text: params.defaultPrompt } })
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
  const forAgent = async act => {
    const { agent } = page()
    if (agent?.block) await act(agent).catch(error => tell({ sorry: error.message }))
  }
  // Also for one that runs in no terminal of Rex.
  const presenting = async act => { const { agent } = page(); if (agent) await act(agent).catch(error => tell({ sorry: error.message })) }
  const actions = {
    size({ width, height, scale, picture }) {
      range = Object.hasOwn(PICTURES, picture) ? PICTURES[picture] : PICTURES.sharp
      level = Math.min(range[1], Math.max(range[0], level))
      size = { width: Math.min(4000, Math.max(200, width)), height: Math.min(4000, Math.max(100, height)), scale: scale > 1 ? 2 : 1 }
      show(page())
    },
    awake({ yes, on }) {
      device = String(on ?? '')
      awake = yes
      left = Date.now()
      if (yes) busyAt = left
      sync()
    },
    /** Which tab of another tool is in front there. Without one, it is ours again. */
    front({ app, id }) {
      const before = fronted
      fronted = app && known.has(`${app}/${id}`) ? { app, id } : undefined
      if (fronted) send('Page.stopScreencast')
      else if (before) show(page())
      sync()
    },
    async mine({ id }) {
      const asking = agents.asking().find(({ held }) => held.id === id)
      if (asking) await view(asking.tab)
    },
    painted() {
      if (onTheWay.length) judge(performance.now() - onTheWay.shift())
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
    extension({ id }) {
      const url = extensions.find(extension => extension.id === id)?.url
      if (url && !page().url.startsWith(`chrome-extension://${id}/`)) chrome.send('Target.createTarget', { url }).catch(() => {})
    },
    // Chrome asks in a window of its own that never shows here, so we ask on the device instead.
    async store() {
      const id = storeId(page().url), added = extensions.find(extension => extension.id === id)
      if (!id) return void chrome.send('Target.createTarget', { url: STORE_URL }).catch(() => {})
      if (offer) return
      if (added) return tell({ offer: { id, name: added.name, remove: true } })
      offer = id
      try {
        const { name, asks } = await download(profile, id, version)
        tell({ offer: { name, asks } })
      } catch (error) { offer = undefined; tell({ offer: { failed: error.message } }) }
    },
    async decide({ yes }) {
      const id = offer
      offer = undefined
      if (!id) return
      if (yes) {
        keep(profile, id)
        const extension = installed(profile).find(extension => extension.id === id)
        try {
          await chrome.send('Extensions.loadUnpacked', { path: extension.path })
          extensions.push(extension)
        } catch { remove(profile, id); tell({ offer: { failed: 'Chrome refused it' } }) }
      } else discard(profile, id)
      showExtensions()
      status()
    },
    async remove({ id }) {
      if (!extensions.some(extension => extension.id === id)) return
      // Chrome only drops one from the store at its next start, so until then it is switched off.
      await chrome.send('Extensions.uninstall', { id }).catch(async () => {
        const tab = await newTab()
        await ask('Page.navigate', { url: 'chrome://extensions' }, tab)
        await ask('Runtime.evaluate', { expression: `chrome.management.setEnabled('${id}', false)`, awaitPromise: true, userGesture: true }, tab)
        await ask('Target.closeTarget', { targetId: tab.id })
      }).catch(() => {})
      remove(profile, id)
      extensions = extensions.filter(extension => extension.id !== id)
      showExtensions()
      status()
    },
    tabs() {
      tell({ list: pages.map(entry => ({
        id: entry.id, title: titles.get(entry.id), site: siteOf(entry.url).host, picture: entry.picture, shown: entry === shown,
        icon: isExtension(entry.url) ? extensions.find(({ id }) => entry.url.includes(id))?.icon : entry.icon,
        agent: entry.agent?.name, asking: !!entry.agent?.held?.message,
      })) })
    },
    tab({ id }) { view(pages.find(entry => entry.id === id)) },
    close({ id }) { if (pages.some(entry => entry.id === id)) chrome.send('Target.closeTarget', { targetId: id }).catch(() => {}) },
    fresh({ url }) { const address = toUrl(url ?? '') ?? 'about:blank'; chrome.send('Target.createTarget', { url: address }).catch(() => {}) },
    async picture() {
      const { data } = await ask('Page.captureScreenshot', { format: 'png' }, page())
      const name = `${siteOf(page().url).host.replace(/[^\w.-]/g, '-')}.png`
      saved = { name, type: 'image/png', path: join(folder ??= newFolder(), 'picture.png') }
      writeFileSync(saved.path, Buffer.from(data, 'base64'), { mode: 0o600 })
      tell({ save: name })
    },
    async film() {
      try {
        if (!film || film.ended) {
          film?.forget()
          film = await record(ask, listeners, page(), status)
          return status()
        }
        await film.stop()
        const { path } = await film.video(join(film.folder, 'recording.mp4'))
        saved = { name: 'recording.mp4', type: 'video/mp4', path }
        tell({ save: saved.name })
      } catch (error) { tell({ sorry: error.message }) }
    },
    // The agent's own terminal, for a person who watches its tab.
    async terminal() { await forAgent(async agent => tell({ terminal: await agents.screen(agent) })) },
    async hover(at) { tell({ hovered: page().agent ? await agents.hover(at).catch(() => null) : null }) },
    async point(at) { await forAgent(async agent => tell({ pointed: await agents.point(agent, at) })) },
    async area(what) { await forAgent(async agent => tell({ pointed: await agents.area(agent, what) })) },
    async say({ text, pointing }) { await forAgent(async agent => { if (text?.trim()) await agents.say(agent, text, pointing); tell({ said: true }) }) },
    async goTo() { await forAgent(agents.goTo) },
    /** The Mac's screen for a person who wants it by themselves. */
    async screen({ yes }) {
      if (yes && !await isShared()) return tell({ sorry: 'Screen Sharing is off on the Mac. Turn it on there, in System Settings > General > Sharing.' })
      taken = !!yes
      endLater()
      status()
    },
    next() { agents.next(page().agent) },
    // A person presents by themselves, whatever the agent knows of it.
    async present({ stop, film }) { await presenting(agent => agents.present(agent, { stop, film })) },
    line({ text }) { agents.line(page().agent, text) },
    async voice() { await presenting(agents.keepVoice) },
    async beside({ on, here }) { await presenting(async agent => { const devices = await agents.beside(agent, { on, here }); if (devices) tell({ devices }) }) },
    take() { agents.take(page().agent) },
    done({ yes }) {
      const agent = page().agent
      if (agent?.held) agents.give(agent, yes)
    },
    go({ url: typed }) { const address = toUrl(typed); if (address) send('Page.navigate', { url: address }) },
    answer({ accept: yes, text }) { send('Page.handleJavaScriptDialog', { accept: yes, promptText: text }, dialog) },
    async back() {
      const history = await send('Page.getNavigationHistory')
      const entry = !isExtension(page().url) && history?.entries[history.currentIndex - 1]
      if (entry) send('Page.navigateToHistoryEntry', { entryId: entry.id })
      else if (pages.length > 1) chrome.send('Target.closeTarget', { targetId: page().id }).catch(() => {})
    },
  }

  // What works while a person has the browser as a normal window.
  // And while it comes back: pictures flow again by then, and two without an answer would stop them for good.
  const AWAY = ['size', 'awake', 'painted', 'done', 'screen', 'terminal', 'say', 'goTo', 'front', 'mine']
  // What counts as a person using the page. Scrolling is only looking.
  const TOUCHES = ['tap', 'press', 'text', 'key', 'go', 'back', 'reload']
  // What the page sends without anybody doing something.
  const QUIET = ['size', 'awake', 'painted', 'terminal', 'tabs', 'front']
  let leaving
  const secret = randomBytes(24).toString('base64url'), path = Buffer.from(`/${secret}`)
  const file = Buffer.from(`${path}/saved`)
  const allowed = (request, path) => {
    const given = Buffer.from(request.url), { hostname } = new URL(`http://${request.headers.host ?? 'none'}`)
    return ['localhost', '127.0.0.1'].includes(hostname) && given.length === path.length && timingSafeEqual(given, path)
  }
  /** The script of a presentation, on another device. Its key opens nothing else. */
  const prompt = (agent, request, response) => {
    const at = what => allowed(request, Buffer.from(`/script/${agent.script.key}${what}`)), headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
    if (request.method === 'GET' && at('')) response.writeHead(200, { ...headers, 'content-type': 'text/html', 'content-security-policy': policy(PROMPTER) }).end(PROMPTER)
    else if (request.method === 'GET' && at('/state')) response.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(agents.scriptOf(agent)))
    else if (request.method === 'POST' && request.headers.origin === `http://${request.headers.host}` && (at('/next') || at('/pause') || at('/captions') || at('/line') || at('/voice') || at('/film') || at('/stop'))) {
      if (at('/line') || at('/voice')) {
        const work = at('/voice') ? agents.keepVoice(agent) : request.toArray().then(parts => agents.line(agent, Buffer.concat(parts).toString().slice(0, 2000)))
        work.then(() => response.writeHead(204).end(), error => response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(error.message))
        return true
      }
      if (at('/next')) agents.next(agent)
      else if (at('/film') || at('/stop')) agents.present(agent, { stop: true, film: at('/film') }).catch(() => {})
      else if (at('/captions')) { agent.script.captions = !agent.script.captions; status() }
      else if (!agent.held) agents.take(agent)
      else if (!agent.held.message) agents.give(agent, true)
      response.writeHead(204).end()
    } else {
      const own = `/script/${agent.script.key}`
      if (!agent.live || !request.url.startsWith(`${own}/tab/`) || !allowed({ url: request.url.slice(0, own.length), headers: request.headers }, Buffer.from(own))) return false
      passOn(request.url.slice(own.length), (app, id) => app === 'rex-recorder' && id === agent.live?.id, request, response)
    }
    return true
  }
  const server = createServer({ requestTimeout: 0 }, (request, response) => {
    if (agents.scripts().some(agent => prompt(agent, request, response))) return
    const inside = request.url.slice(path.length)
    if (inside.startsWith('/tab/') && allowed({ url: request.url.slice(0, path.length), headers: request.headers }, path)) return passOn(inside, (app, id) => known.has(`${app}/${id}`) || app === 'rex-recorder' && agents.isLive(id), request, response)
    if (saved && allowed(request, file)) {
      response.writeHead(200, { 'content-type': saved.type, 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${saved.name}"` })
      return createReadStream(saved.path).on('error', () => response.end()).pipe(response)
    }
    for (const [name, [type, body]] of Object.entries(FILES)) if (allowed(request, Buffer.from(path + name))) {
      return response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN' }).end(body)
    }
    if (!allowed(request, path)) return response.writeHead(404, { 'content-type': 'text/plain' }).end('Open the whole link that rex-browser-web printed. The code at its end changes every run.')
    response.writeHead(200, {
      'content-type': 'text/html', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
    }).end(PAGE)
  })
  server.on('upgrade', (request, socket) => {
    if (request.headers.origin !== `http://${request.headers.host}`) return socket.destroy()
    if (allowed(request, Buffer.from(`${path}/screen`)) && viewer && (taken || page()?.agent?.held?.screen)) {
      unmirror?.()
      clearTimeout(ending)
      onScreen++
      socket.on('close', () => { onScreen--; busyAt = Date.now(); endLater() })
      unmirror = mirror(request, socket)
      stepOut()
      return
    }
    if (!allowed(request, path)) return socket.destroy()
    viewer?.close()
    const mine = accept(request, socket, data => {
      if (viewer !== mine) return
      let message
      try { message = JSON.parse(data) } catch { return }
      if (!Object.hasOwn(actions, message?.type) || !page()) return
      if (!QUIET.includes(message.type)) busyAt = Date.now()
      if ((away || returning) && !AWAY.includes(message.type)) return
      if (TOUCHES.includes(message.type)) agents.share(page().agent)
      actions[message.type](message)
    }, () => {
      if (viewer !== mine) return
      viewer = undefined
      unmirror?.()
      left = Date.now()
      awake = false
      fronted = undefined
      send('Page.stopScreencast')
      // Somebody who took a tab without being asked and left would block the agent for good.
      leaving = setTimeout(() => { for (const { agent } of pages) if (agent?.held && !agent.held.message) agents.give(agent, true) }, 120_000)
    })
    clearTimeout(leaving)
    viewer = mine
    onTheWay = []
    offer = told = undefined
    showExtensions()
    status()
    sync()
    if (wanted) tell({ show: wanted })
    wanted = undefined
  })
  const listen = port => new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  // Rex keeps a port forward for every port it ever opened, so use the same one each time.
  await listen(47392).catch(error => { if (error.code !== 'EADDRINUSE') throw error; return listen(0) })

  link = `http://localhost:${server.address().port}${path}`
  const isHere = on => !!viewer && awake && (!on || !!device && isNamed(device, on))
  /** Brings a tab of another tool to the front. That tool has seen to it that it is its turn. */
  const showTab = async ([app, id], on) => {
    await ready.promise
    sync()
    const tab = queue.others().find(one => one.app === app && one.id === id)
    if (!tab) throw new Error('Nothing like that waits here.')
    if (isHere(on)) { tell({ show: { app, id } }); return 'the device that has it open' }
    wanted = { app, id }
    return openOn(link, on)
  }
  /** Shows the page to a person: where it is open already, else on a device. For a request it waits for its turn, and keeps trying while it is `wanted`. */
  const call = async (on, address, { held, wanted, say } = {}) => {
    // The browser's own first tab would come after it, and be the one that shows.
    await ready.promise
    if (address) actions.fresh({ url: address })
    const opened = device => { if (held) held.opened = true; sync(); return device }
    for (let waits = false; ;) {
      const turn = !held || queue.isTurn(held)
      if (isHere(on) && (!fronted || turn)) {
        tell({ show: {} })
        return opened('the device that has it open')
      }
      if (turn) try {
        const device = await openOn(link, on)
        busyAt = Date.now()
        return opened(device)
      } catch (error) {
        if (!wanted?.()) throw error
        // With nobody there everything waits. Else the others go first.
        if (!error.nobody) opened()
      } else if (!waits) {
        waits = true
        say('They are busy with something else. It opens when that is done.')
      }
      await new Promise(resolve => setTimeout(resolve, turn ? 15_000 : 3000))
      if (!wanted()) throw new Error('No longer needed')
    }
  }
  agents = serveAgents(profile, { size: () => size, device: () => viewer && awake && device || lastUsed(), openScript: (key, on) => openBeside(`http://localhost:${server.address().port}/script/${key}`, on), showTab, watched: seen, frameOf: entry => entry === shown && seen() ? entry.picture : undefined, pages, listeners, newTab, view, front, send, ask, tell, call, shown: page, changed: () => { status(); sync() }, away: () => !!(away || returning), settled: () => returning, quit: () => stop(0) })
  setInterval(async () => { if (viewer && awake) tell({ steps: await stepsAt(page()?.agent?.block) ?? null }) }, 2000)
  setInterval(() => agents.sweep(), 60_000)
  setInterval(sync, 3000)
  // The strip ends the recording. Without a page nobody would, and the agent would wait for ever.
  let alone = 0
  setInterval(() => {
    const here = agents.live(false), live = here ?? agents.live(true)
    alone = live?.end && !(here ? viewer : Date.now() - live.seen < 5000) ? alone + 1 : 0
    if (alone === 5) finish(live.id).catch(() => {})
  }, 3000)
  // Started by an agent, so nobody else will close it.
  if (background) setInterval(() => {
    const limit = pages.every(entry => entry.url === 'about:blank') ? 300_000 : 7_200_000
    if (!(viewer && awake) && !queue.others().length && Math.min(agents.idle(), Date.now() - left) > limit) stop(0)
  }, 60_000)

  const begin = async () => {
    await chrome.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
    extensions = await load(chrome, profile)
    await chrome.send('Target.setDiscoverTargets', { discover: true })
    await chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    await ready.promise
  }
  await begin()
  version = (await chrome.send('Browser.getVersion')).product.split('/')[1]
  findUpdates(profile, version).catch(() => {})
  if (url !== 'about:blank') send('Page.navigate', { url })
  return link
}
