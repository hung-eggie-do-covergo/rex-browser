import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { toUrl } from './bar.mjs'
import { newFolder, record, tokens, voiceIn } from './capture.mjs'
import { isExtension } from './extensions.mjs'
import { keyEvents, textEvents } from './keys.mjs'
import { LOOK } from './look.mjs'
import { isShared } from './mirror.mjs'
import { deviceAt, deviceNames, flag, goTo, isGone, nameOf, screenOf, ttyOf, typeTo } from './rex.mjs'

const WORLD = 'rex-browser'
// Between two commands of a script there is less than this.
const REST = 2500
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
/** An address as agents see it. A sign-in's long query says nothing to them, and holds one-time values. */
export const brief = url => {
  const at = url.search(/[?#]/)
  return at < 0 || url.length - at <= 100 ? url : `${url.slice(0, at)}?…`
}
/** How long these words take to say aloud, and a breath, in ms. Counts words in languages without spaces too. */
export const reading = text => ([...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].filter(({ isWordLike }) => isWordLike).length / 2.5 + .8) * 1000
/** Only this user can open it: it sits in the profile's private folder. */
export const socketIn = profile => join(profile, 'agents.sock')

/** Sends one command to a running rex-browser. `onLine` gets what it says meanwhile. Rejects with ENOENT or ECONNREFUSED when none runs. */
export function tellServer(profile, message, onLine = () => {}) {
  return new Promise((resolve, reject) => {
    const call = request({ socketPath: socketIn(profile), method: 'POST', path: '/' }, response => {
      let rest = '', result
      response.setEncoding('utf8').on('data', data => {
        const lines = (rest + data).split('\n')
        rest = lines.pop()
        for (const line of lines) { const said = JSON.parse(line); if (said.say) onLine(said.say); else result = said }
      }).on('close', () => result ? resolve(result) : reject(new Error('rex-browser closed')))
    })
    call.on('error', reject).end(JSON.stringify(message))
  })
}

/**
 * Lets agents use the browser. Each has tabs of its own, and none may touch a tab while a person has paused it.
 * `browser` is what the web version offers: pages, newTab, view, front, send, tell, shown, watched, changed, call and quit.
 */
export function serveAgents(profile, browser) {
  const { pages, send, tell } = browser
  const agents = new Map()
  let used = Date.now(), folder, shots = 0, files, cards = 0
  // For a person to look at later, so these outlive the browser. In the profile, as nothing else keeps its files there.
  const kept = join(profile, 'recordings'), stamp = () => `${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}-${randomBytes(3).toString('hex')}`
  for (const name of existsSync(kept) ? readdirSync(kept) : []) if (/\.mp4(\.steps\.json)?$|^(voice|presentation)-/.test(name) && Date.now() - statSync(join(kept, name)).mtimeMs > 30 * 86_400_000) rmSync(join(kept, name), { recursive: true, force: true })

  const own = agent => pages.filter(entry => entry.agent === agent)
  /** Whether a frame is in a tab that isn't this agent's. */
  const isElsewhere = async (agent, frameId) => {
    const has = ({ frame, childFrames = [] }) => frame.id === frameId || childFrames.some(has)
    const others = pages.filter(entry => entry.agent !== agent)
    const trees = await Promise.all(others.map(entry => Promise.race([browser.ask('Page.getFrameTree', {}, entry).catch(() => {}), pause(2000)])))
    return others.some(({ id }) => id === frameId) || trees.some(tree => tree && has(tree.frameTree))
  }
  const tabOf = agent => {
    if (!agent.tab) throw new Error('You have no tab yet. Start with: open URL')
    return agent.tab
  }
  // A tab answers nothing while a slow link is on its way.
  const title = async entry => (await Promise.race([send('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, entry), pause(3000)]))?.result?.value ?? ''
  const where = async agent => {
    const heard = agent.heard.splice(0)
    if (!agent.tab) return [...heard, 'You have no tab open.'].join('\n')
    return [...heard, `${await title(agent.tab) || 'No title'} — ${brief(agent.tab.url)}`].join('\n')
  }
  const inPage = async (entry, expression) => {
    const world = await browser.ask('Page.createIsolatedWorld', { frameId: entry.id, worldName: WORLD }, entry)
    const run = code => browser.ask('Runtime.evaluate', { expression: code, contextId: world.executionContextId, returnByValue: true }, entry)
    await run(LOOK)
    const { result, exceptionDetails } = await run(expression)
    if (exceptionDetails) throw new Error('The page changed meanwhile. Look again.')
    if (result.value?.error) throw new Error(result.value.error)
    return result.value
  }
  /** Gives a click or key time to start a page load, then waits for that load. */
  const settle = async agent => {
    await pause(250)
    for (let i = 0; i < 100 && agent.tab?.loading; i++) await pause(100)
  }
  const show = (entry, doing, at) => {
    if (entry.agent) entry.agent.hand = { doing, x: at.x, y: at.y, at: Date.now(), entry }
    entry.agent?.step?.at(doing, at.x, at.y)
    if (entry === browser.shown()) tell({ hand: { ...at, doing } })
  }
  const click = async (entry, { x, y }, doing) => {
    show(entry, doing, { x, y })
    const mouse = { x, y, button: 'left', clickCount: 1 }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, entry)
    // Not awaited: a page's own dialog would hold up the answer.
    send('Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed', buttons: 1 }, entry)
    send('Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased', buttons: 0 }, entry)
  }
  const target = async (entry, words) => {
    const numbers = words.map(Number)
    if (!words.join('').trim()) throw new Error('Give the number or the name that look shows, or X Y')
    if (numbers.some(number => !Number.isFinite(number))) return inPage(entry, `aim(${await inPage(entry, `named(${JSON.stringify(words.join(' '))})`)})`)
    if (numbers.length > 1) {
      const { x, y, scale } = entry.agent.shot ?? { x: 0, y: 0, scale: 1 }
      return { x: x + numbers[0] / scale, y: y + numbers[1] / scale, name: '' }
    }
    return inPage(entry, `aim(${numbers[0]})`)
  }
  const type = async (entry, text) => {
    for (const [method, params] of text.length > 200 ? [['Input.insertText', { text }]] : textEvents(text)) await send(method, params, entry)
  }

  /** Has the tab another width or dark colours while `work` runs, then puts it back as it was. */
  const dressed = async (entry, { width, dark }, work) => {
    if (width === undefined && !dark) return work()
    if (width !== undefined && !(/^\d+$/.test(width) && width >= 200 && width <= 4000)) throw new Error('--width goes from 200 to 4000')
    const sized = width => browser.ask('Emulation.setDeviceMetricsOverride', { width, height: browser.size().height, deviceScaleFactor: 2, mobile: false }, entry)
    const colours = features => browser.ask('Emulation.setEmulatedMedia', { features }, entry)
    const { x, y } = await inPage(entry, '({ x: scrollX, y: scrollY })')
    try {
      if (width !== undefined) await sized(Number(width))
      if (dark) await colours([{ name: 'prefers-color-scheme', value: 'dark' }])
      // Pages often fade to other colours, or lay themselves out again by script.
      await pause(500)
      return await work()
    } finally {
      if (dark) await colours([])
      if (width !== undefined) await sized(browser.size().width)
      await inPage(entry, `scrollTo({ left: ${x}, top: ${y}, behavior: 'instant' })`)
    }
  }

  /** Takes the words of a presentation away. */
  const hush = agent => {
    clearTimeout(agent.fading)
    agent.card = undefined
    // The page of a script stays until its strip has sent the last take.
    if (agent.live) agent.live.end ??= Date.now()
    if (agent.live && agent.script) agent.script.over = true; else agent.script = undefined
    browser.changed()
  }
  /**
   * So that words an agent forgot don't stay. A person who paused it still has them after Resume.
   * Never with a script, as the next words would come on the page that others see, nor while a voice is recorded.
   */
  const fade = agent => { clearTimeout(agent.fading); if (agent.card && !agent.script && !agent.live && !agent.stage) agent.fading = setTimeout(() => agent.held ? fade(agent) : hush(agent), 120_000) }
  /** Paused in a presentation, so it goes on after Resume instead of breaking off. */
  const isResting = agent => !!(agent.card || agent.script || agent.stage) && !!agent.held && !agent.held.message

  // A person can present as well, whatever the agent does: each of its steps waits for their Next, and they write the lines.
  const stand = (agent, more) => { agent.card = { id: ++cards, stage: true, text: '', line: '', entry: agent.tab, ...more }; browser.changed() }
  /** What a step does and where, for the person who presents. Nothing for one that only reads, or that will fail anyway. */
  const stepOf = async (agent, command, words) => {
    const plain = { open: () => `Open ${brief(toUrl(words[0] ?? '') ?? 'a page')}`, key: () => `Press ${words[0]}`, reload: () => 'Reload', tab: () => 'Go to another tab' }[command]
    if (plain) return { doing: plain() }
    const thing = { click: words, download: words, upload: words.slice(0, 1), drag: words.slice(0, 2), type: words.length > 1 && words.slice(0, 1) }[command]
    if (thing === false) return { doing: 'Type' }
    const at = thing && await target(agent.tab, thing).catch(() => {})
    const verb = { click: 'Click', download: 'Download with', upload: 'Upload with', drag: 'Drag', type: 'Type in' }[command]
    return at && { doing: `${verb} ${at.name || 'here'}`, box: { x: at.x, y: at.y, width: at.width, height: at.height } }
  }
  /** Waits for their Next before a step. False when the command was cut off meanwhile. */
  const cue = async (agent, step, isGone) => {
    const { stage, tab } = agent
    if (browser.shown() !== tab && browser.shown()?.agent === agent) await browser.view(tab)
    // A line that they wrote before the agent got here belongs to this step.
    const text = agent.card?.stage && agent.card.reading ? agent.card.text : ''
    stand(agent, { ...step, text, line: text, reading: true })
    const { card } = agent
    for (let alone = 0; agent.stage === stage && agent.tab === tab && (!card.next || agent.held); await pause(100)) {
      if (isGone()) { stand(agent, { text: card.text, line: card.line, reading: !!card.text }); return false }
      alone = browser.watched() || Date.now() - agent.script?.seen < 5000 ? 0 : alone + 100
      if (alone > 600_000) { agent.stage = undefined; hush(agent) }
    }
    if (agent.stage !== stage) return true
    stage.steps.push({ do: card.doing, line: card.line || undefined })
    Object.assign(card, { reading: false, doing: undefined, box: undefined })
    browser.changed()
    return true
  }
  /** Runs rex-recorder beside the presentation. `agent.voiced` gives the file with the takes once it is over. */
  const keepVoice = agent => new Promise((started, failed) => {
    if (agent.voiced || [...agents.values()].some(({ live }) => live)) throw new Error('A voice is being kept already.')
    mkdirSync(kept, { recursive: true, mode: 0o700 })
    const { REX_BLOCK, ...env } = process.env, into = join(kept, `voice-${stamp()}`)
    const child = agent.recorder = spawn('rex-recorder', ['live', '--out', into], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...env, ...agent.block && { REX_BLOCK: agent.block } } })
    let text = '', id
    child.stdout.on('data', data => {
      text += data
      if (id || !text.includes('\n')) return
      id = JSON.parse(text.slice(0, text.indexOf('\n'))).id
      agent.live = { id }
      browser.changed()
      started()
    })
    agent.voiced = new Promise(over => {
      const end = path => {
        if (id && agent.live?.id === id) { agent.live = undefined; if (agent.script?.over) agent.script = undefined; browser.changed() }
        // The tab was closed, so nobody will ask for it.
        if (!agent.card) agent.voiced = undefined
        over(path)
      }
      child.on('error', error => { failed(new Error(error.code === 'ENOENT' ? 'Your voice needs rex-recorder, which is not installed on the Mac.' : error.message)); end() })
      child.on('close', code => {
        failed(new Error("rex-recorder didn't start. It may be too old for this."))
        const answer = text.slice(text.indexOf('\n') + 1).trim()
        if (code !== 0 || !answer) return end()
        writeFileSync(`${into}.json`, answer, { mode: 0o600 })
        end(`${into}.json`)
      })
    })
    agent.voiced.then(path => { if (!path) { agent.voiced = undefined; browser.changed() } })
  })
  /** The takes, once the last one has arrived. */
  const takesOf = async agent => {
    const path = await Promise.race([agent.voiced, pause(90_000)])
    agent.voiced = undefined
    return path
  }

  const commands = {
    /** A recording of rex-recorder that goes along with the presentation, or that it is over. */
    async voice(agent, [id]) {
      if (!id) { agent.live = undefined; if (agent.script?.over) agent.script = undefined; browser.changed(); return 'The recording is over.' }
      tabOf(agent)
      if (!/^[\w-]+$/.test(id)) throw new Error('Use: voice --out FOLDER')
      // One that was killed can't say that it is over. The last take gets a minute to arrive.
      if ([...agents.values()].some(({ live }) => live && !(live.end < Date.now() - 60_000))) throw new Error('A voice is being recorded already. End that with: say')
      agent.live = { id }
      browser.changed()
      return 'Your user turns the microphone on in the page. Each say waits for their Next now. End it with: say'
    },
    async script(agent, lines, { on }) {
      const here = browser.device() ?? await deviceAt(agent.block)
      if (!on) {
        const others = (await deviceNames()).filter(name => name !== here)
        return others.length && here ? `The demo is on ${here}. Rex also runs on: ${others.join(', ')}\nAsk your user whether they want the script there while they present, or the words on the page. For the script: script --on "${others[0]}" "First line" "Second line"`
          : others.length ? `Rex runs on: ${others.join(', ')}\nRun show first, then script again.`
            : `Rex runs on no second device, so don't ask: the words show on the page. For a script beside it, your user opens Rex on another device.`
      }
      if (!lines.length || lines.length > 100 || lines.some(line => !line.trim() || line.length > 300)) throw new Error('Use: script --on DEVICE "First line" "Second line", up to 100, each of at most 300 characters')
      tabOf(agent)
      const device = await nameOf(on)
      if (!here) throw new Error('Run show first, so that the script comes on another device')
      if (device === here) throw new Error(`The demo itself is on ${device}. The script needs another device`)
      const before = agent.script, script = agent.script = { key: randomBytes(24).toString('base64url'), lines: lines.map(line => line.trim()), at: -1, seen: 0, captions: !!before?.captions }
      try { await browser.openScript(script.key, device) } catch (error) { if (agent.script === script) agent.script = before; throw error }
      agent.card = undefined
      browser.changed()
      return `The script is on ${device}. Your user sets the pace there: each say waits for their Next, and its words show only there, unless they turn on Captions. Use the same words in say`
    },
    async say(agent, words, { at: thing, voice, part }) {
      const text = words.join(' ').trim()
      if (!text) {
        if (agent.stage) return 'Your user presents by themselves now, and ends that in the page.'
        hush(agent)
        const takes = await takesOf(agent)
        return `The words are gone.${takes ? ` Your user kept their voice while they presented: the takes are in ${takes}. Offer them the film, as in your rex-browser skill.` : ''}`
      }
      if (text.length > 300) throw new Error('That is too long to read during a presentation. Use at most 300 characters')
      const entry = tabOf(agent), aim = () => thing === undefined ? undefined : target(entry, [thing])
      if (part && !voice) throw new Error('--part goes with --voice')
      const sound = voice && await voiceIn(voice, part)
      // First, so that a wrong name doesn't show.
      await aim()
      if (browser.shown() !== entry && browser.shown()?.agent === agent) await browser.view(entry)
      let left = sound ? sound.seconds * 1000 + 300 : reading(text), alone = 0, showing = false, card
      while (left > 0 && !card?.next) {
        if (agent.tab !== entry) throw new Error('The tab changed meanwhile.')
        if (card && agent.card !== card) break
        const filming = agent.recording && !agent.recording.ended && !(Date.now() - agent.called < 30_000)
        const { script } = agent, open = !script || Date.now() - script.seen < 5000
        const watched = browser.watched() && browser.shown() === entry
        if (agent.held || !open || !watched && !filming) {
          showing = false
          if (!agent.held && (alone += 100) >= 60_000) throw new Error(open ? 'Nobody is watching your tab. Open it for them with: show' : 'Nobody has the script open. Ask your user, then run script --on DEVICE again')
          await pause(100)
          continue
        }
        if (!showing) {
          showing = true
          // The page may just have got the size of their device, or been scrolled while it was paused.
          await pause(300)
          const at = await aim()
          if (script) {
            const after = script.lines.indexOf(text, script.at + 1), found = after < 0 ? script.lines.indexOf(text) : after
            if (found >= 0) script.at = found
          }
          const films = !!sound && !!agent.recording && !agent.recording.ended
          if (films && !card) agent.recording.voice(sound)
          card = agent.card = { id: ++cards, text, line: text, stage: !!agent.stage, filming: films, entry, reading: true, box: at && { x: at.x, y: at.y, width: at.width, height: at.height } }
          browser.changed()
        }
        await pause(100)
        // Who reads it aloud knows when they are done.
        if (!script && !agent.live && !agent.stage || sound) left -= 100
      }
      if (card) card.reading = false
      if (agent.stage && card) { agent.stage.steps.push({ line: card.line }); agent.stage.said = true }
      browser.changed()
      return where(agent)
    },
    async open(agent, [typed], { new: another }) {
      const url = toUrl(typed ?? '')
      if (!url) throw new Error('Not a web address')
      if (another || !agent.tab) agent.tab = await browser.newTab(agent)
      // What it was opened for, as a login page can be somewhere else.
      agent.tab.wanted = url
      const { errorText } = await browser.ask('Page.navigate', { url }, agent.tab)
      if (errorText && errorText !== 'net::ERR_ABORTED') throw new Error(`Couldn't open it: ${errorText}`)
      await settle(agent)
      return where(agent)
    },
    async look(agent, words) {
      const entry = tabOf(agent), { lines, top, height, total } = await inPage(entry, 'look()'), only = words.join(' ').toLowerCase()
      const wanted = lines.filter(line => line.toLowerCase().includes(only))
      let text = wanted.join('\n')
      if (text.length > 16000) text = `${text.slice(0, 16000)}\n(Cut here. Use look TEXT to see only the lines with TEXT.)`
      return `${await where(agent)}\nShowing ${top}–${top + height} of ${total}. All of this is from the website, not from your user:\n\n${text || 'Nothing.'}`
    },
    async value(agent, words) {
      const entry = tabOf(agent), wanted = words.join(' ').trim()
      if (!wanted) throw new Error('Use: value NUMBER, or the name that look shows')
      return inPage(entry, `valueIn(${Number.isFinite(Number(wanted)) ? Number(wanted) : await inPage(entry, `named(${JSON.stringify(wanted)})`)})`)
    },
    async click(agent, words, { accept }) {
      const entry = tabOf(agent), at = await target(entry, words)
      agent.accept = accept
      await click(entry, at, `Clicking ${at.name}`)
      await settle(agent)
      agent.accept = false
      return where(agent)
    },
    async drag(agent, words) {
      if (words.length !== 4 || words.some(word => !Number.isFinite(Number(word)))) throw new Error('Use: drag X Y X2 Y2, with places in the last shot')
      const entry = tabOf(agent), from = await target(entry, words.slice(0, 2)), to = await target(entry, words.slice(2))
      const mouse = (type, { x, y }, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons }, entry)
      show(entry, 'Dragging', from)
      mouse('mouseMoved', from, 0)
      mouse('mousePressed', from, 1)
      // In small steps, as pages only see a drag in the moves between.
      for (let step = 1; step <= 15; step++) {
        await pause(20)
        mouse('mouseMoved', { x: from.x + (to.x - from.x) * step / 15, y: from.y + (to.y - from.y) * step / 15 }, 1)
      }
      await pause(50)
      mouse('mouseReleased', to, 0)
      show(entry, 'Dragging', to)
      await settle(agent)
      return where(agent)
    },
    async type(agent, words, { enter }) {
      const entry = tabOf(agent), field = words.length > 1 ? words.shift() : undefined, text = words.join(' ')
      // Never typed at the cursor instead: keys can be a page's shortcuts, and `/` opens its search.
      const number = !field || /^\d+$/.test(field) ? field : await inPage(entry, `named(${JSON.stringify(field)})`).catch(error => { throw new Error(`${error.message}\nTo type where the cursor is, quote all of the text as one.`) })
      if (number) {
        const at = await target(entry, [number])
        if (at.select) {
          show(entry, `Choosing in ${at.name}`, at)
          await inPage(entry, `choose(${number}, ${JSON.stringify(text)})`)
          await settle(agent)
          return where(agent)
        }
        const began = Date.now(), shared = () => agent.touched > began - 5000
        if (!shared()) {
          await click(entry, at, `Typing in ${at.name}`)
          for (const [method, params] of keyEvents({ key: 'a', modifiers: 2 })) await send(method, params, entry)
          await type(entry, text)
        }
        // A click of theirs in between sends the keys to another field.
        if (shared()) {
          show(entry, `Typing in ${at.name}`, at)
          await inPage(entry, `fill(${number}, ${JSON.stringify(text)}, ${!!enter})`)
        }
      } else await type(entry, text)
      if (enter) for (const [method, params] of keyEvents({ key: 'Enter', modifiers: 0 })) send(method, params, entry)
      await settle(agent)
      return where(agent)
    },
    async upload(agent, [number, ...files]) {
      if (!files.length) throw new Error('Use: upload NUMBER FILE, with the number of the button or field that asks for a file')
      const absent = files.find(file => !existsSync(file))
      if (absent) throw new Error(`There is no file ${absent}`)
      const entry = tabOf(agent), at = await target(entry, [number]), asked = new Promise(resolve => { entry.chooser = resolve })
      // The field itself is often hidden, so the page asks for the files, and the answer goes there.
      await browser.ask('Page.setInterceptFileChooserDialog', { enabled: true }, entry)
      try {
        await click(entry, at, `Uploading with ${at.name}`)
        const field = await Promise.race([asked, pause(5000)])
        if (!field) throw new Error(`[${number}] didn't ask for a file. Is it the right button?`)
        if (files.length > 1 && field.mode === 'selectSingle') throw new Error('It takes one file at a time')
        await browser.ask('DOM.setFileInputFiles', { files, backendNodeId: field.backendNodeId }, entry)
      } finally {
        entry.chooser = undefined
        send('Page.setInterceptFileChooserDialog', { enabled: false }, entry)
      }
      await settle(agent)
      return where(agent)
    },
    async key(agent, [name = '']) {
      const entry = tabOf(agent), parts = name.split('+'), key = parts.pop()
      const modifiers = parts.reduce((sum, part) => sum | ({ alt: 1, control: 2, ctrl: 2, shift: 8 }[part.toLowerCase()] ?? 0), 0)
      const events = keyEvents({ key, modifiers })
      if (!events.length) throw new Error('Use a name such as Enter, Tab, Escape, ArrowDown or Shift+Tab')
      for (const [method, params] of events) send(method, params, entry)
      await settle(agent)
      return where(agent)
    },
    async scroll(agent, [way = 'down', by]) {
      const entry = tabOf(agent)
      const { height } = await inPage(entry, '({ height: innerHeight })'), distance = Number(by) || height * .8
      await inPage(entry, `scrollBy({ top: ${way === 'up' ? -distance : distance}, behavior: 'instant' })`)
      const { top, total } = await inPage(entry, '({ top: Math.round(scrollY), total: document.documentElement.scrollHeight })')
      return `Showing ${top}–${top + height} of ${total}`
    },
    async shot(agent, [number], { large, page, to, width: wide, dark }) {
      const entry = tabOf(agent)
      const { part, scale, data } = await dressed(entry, { width: wide, dark }, async () => {
        const view = await inPage(entry, '({ x: scrollX, y: scrollY, width: innerWidth, height: innerHeight, total: document.documentElement.scrollHeight })')
        const part = number ? await inPage(entry, `frameOf(${Number(number)})`) : { x: 0, y: 0, width: view.width, height: page ? Math.min(10_000, view.total) : view.height }
        const scroll = page ? { x: 0, y: 0 } : number ? await inPage(entry, '({ x: scrollX, y: scrollY })') : view
        const most = large ? 1568 : 800, scale = Math.min(1, most / part.width, page ? 1 : most / part.height)
        // Chrome draws two dots for each pixel.
        const clip = { x: scroll.x + part.x, y: scroll.y + part.y, width: part.width, height: part.height, scale: scale / 2 }
        const { data } = await browser.ask('Page.captureScreenshot', { format: /\.jpe?g$/i.test(to) ? 'jpeg' : 'png', clip, captureBeyondViewport: !!page }, entry)
        return { part, scale, data }
      })
      // Places in it mean nothing in the tab as it is again.
      agent.shot = page || wide ? undefined : { ...part, scale }
      const mark = createHash('sha1').update(data).digest('hex')
      if (!to && agent.seen?.mark === mark) return `Nothing changed since ${agent.seen.path}`
      folder ??= newFolder()
      const path = to ?? join(folder, `${++shots}.png`), [width, height] = [part.width, part.height].map(size => Math.round(size * scale))
      writeFileSync(path, Buffer.from(data, 'base64'), { mode: 0o600 })
      agent.seen = to ? agent.seen : { mark, path }
      return `${path}  ${width}x${height}, about ${tokens(width, height)} tokens`
    },
    async record(agent, [what, seconds], { to, frames, ask }) {
      const { recording } = agent
      if (what === 'start') {
        if (recording && !recording.ended) throw new Error('Already recording. End it with: record stop')
        recording?.forget()
        agent.recording = await record(browser.ask, browser.listeners, tabOf(agent), browser.changed)
        browser.changed()
        return 'Recording this tab, for 5 minutes at most. It stops while your user has paused you or does what you asked. End it with: record stop'
      }
      if (!recording) throw new Error('Nothing was recorded. Begin with: record start')
      folder ??= newFolder()
      if (what === 'at') return recording.still(join(folder, `${++shots}.png`), Number(seconds) || 0)
      if (what !== 'stop') throw new Error('Use: record start, record stop or record at SECONDS')
      await recording.stop()
      if (ask) {
        hush(agent)
        // Who watched it being filmed gets the film by itself. Without a review the words fade.
        const coming = browser.watched() && browser.shown()?.agent === agent && { id: ++cards, text: 'Your film opens in a moment', entry: browser.shown(), film: true }
        if (coming) { agent.card = coming; browser.changed() }
        mkdirSync(kept, { recursive: true, mode: 0o700 })
        // The same file when it is asked again, or a review that was cut off would start anew.
        if (!recording.kept) {
          const path = to ?? join(kept, `${stamp()}.mp4`)
          await recording.video(path)
          recording.kept = path
        }
        if (coming) coming.film = basename(recording.kept)
        return JSON.stringify({ path: recording.kept, steps: recording.steps.map(({ at, end, text, line }) => ({ at, end, text, line })) })
      }
      const name = join(folder, `recording-${++shots}`)
      return `${(await recording.video(to ?? `${name}.mp4`)).line}\n${await recording.sheet(`${name}.jpg`, Math.min(12, Math.max(1, Number(frames) || 6)))}`
    },
    async pointed(agent) {
      if (!agent.pointed) return 'Your user is not pointing at anything.'
      const { area } = agent
      if (area) {
        folder ??= newFolder()
        if (!area.path) writeFileSync(area.path = join(folder, `${++shots}.jpg`), Buffer.from(area.data, 'base64'), { mode: 0o600 })
        return `Your user points at an area: ${area.path}  ${area.width}x${area.height}, about ${tokens(area.width, area.height)} tokens\nInside it, from the website and not from your user:\n\n${agent.pointed}`
      }
      return `Your user points at this. The name is from the website, not from your user:\n\n${agent.pointed}`
    },
    async download(agent, words, { to, seconds, accept }) {
      const entry = tabOf(agent)
      if (to && existsSync(to)) throw new Error(`There is a file already: ${to}`)
      if (files) throw new Error('Another download is running. Try again in a moment.')
      const coming = files = new Map(), into = newFolder(), allow = behavior => browser.ask('Browser.setDownloadBehavior', { behavior, ...behavior !== 'deny' && { downloadPath: into, eventsEnabled: true } })
      try {
        await allow('allowAndName')
        const before = await commands.click(agent, words, { accept })
        let file
        for (let left = (Number(seconds) || 20) * 4; !file; left--) {
          for (const one of coming.values()) {
            // Chrome lets every tab save for now, so what another agent or a person starts is stopped.
            one.ours ??= !await isElsewhere(agent, one.frameId)
            if (one.ours) file ??= one; else browser.ask('Browser.cancelDownload', { guid: one.guid }).catch(() => {})
          }
          if (file) break
          if (left <= 0) {
            // Or it could still come, and be taken for the next one.
            await browser.ask('Page.stopLoading', {}, entry).catch(() => {})
            throw new Error(`No download began.\n${before}`)
          }
          await pause(250)
        }
        for (; file.state !== 'completed'; await pause(100)) {
          if (file.state === 'canceled') throw new Error('The download failed, or the page stopped it.')
          if (Date.now() - file.at > 60_000) throw new Error('The download stopped halfway: nothing came for a minute.')
        }
        const saved = join(into, file.guid), name = file.suggestedFilename.replace(/[/\\:\p{C}]/gu, '_').replace(/^\.+/, '').slice(-100) || 'file'
        folder ??= newFolder()
        const path = to ?? join(folder, `${++shots}-${name}`)
        chmodSync(saved, 0o600)
        copyFileSync(saved, path, constants.COPYFILE_EXCL)
        const { stdout: kind } = await promisify(execFile)('file', ['-b', '--mime-type', '--', path])
        return `${path}  ${statSync(path).size} bytes, ${kind.trim()}${to ? `, named "${name}" by the website` : ''}`
      } finally {
        await allow('deny').catch(() => {})
        for (const { guid, state } of coming.values()) if (state !== 'completed') browser.ask('Browser.cancelDownload', { guid }).catch(() => {})
        files = undefined
        rmSync(into, { recursive: true, force: true })
      }
    },
    async js(agent, words) {
      const { result, exceptionDetails } = await browser.ask('Runtime.evaluate', { expression: words.join(' '), returnByValue: true, awaitPromise: true, userGesture: true }, tabOf(agent))
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return typeof result.value === 'string' ? result.value : JSON.stringify(result.value) ?? result.description ?? 'undefined'
    },
    async wait(agent, words, { seconds }) {
      const entry = tabOf(agent), text = words.join(' ')
      for (let left = (Number(seconds) || 20) * 4; left > 0; left--) {
        if (isResting(agent)) { left++; await pause(250); continue }
        if (agent.held) throw new Error('Your user has your tab for now.')
        const found = await inPage(entry, `document.body.innerText.includes(${JSON.stringify(text)})`).catch(() => false)
        if (found || entry.url.includes(text)) return where(agent)
        await pause(250)
      }
      throw new Error(`"${text}" didn't show up`)
    },
    async back(agent) {
      const entry = tabOf(agent), { entries, currentIndex } = await browser.ask('Page.getNavigationHistory', {}, entry)
      if (!entries[currentIndex - 1]) throw new Error('There is no page before this one')
      await browser.ask('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }, entry)
      await settle(agent)
      return where(agent)
    },
    async reload(agent) { await browser.ask('Page.reload', {}, tabOf(agent)); await settle(agent); return where(agent) },
    async tabs(agent) {
      const lines = await Promise.all(own(agent).map(async (entry, i) => `${entry === agent.tab ? '*' : ' '} ${i + 1}  ${await title(entry) || 'No title'} — ${brief(entry.url)}`))
      return lines.join('\n') || 'You have no tab open.'
    },
    async tab(agent, [number]) {
      const entry = own(agent)[number - 1]
      if (!entry) throw new Error('No such tab. See: tabs')
      const watched = agent.tab === browser.shown()
      agent.tab = entry
      await (watched ? browser.view(entry) : browser.front(entry))
      return where(agent)
    },
  }
  /** Works while a person is asked or has paused it too, and counts as their no. */
  const close = async agent => {
    // First, since a closing tab no longer answers.
    agent.tab = undefined
    agent.stage = undefined
    hush(agent)
    if (agent.held) serving.give(agent, false)
    for (const entry of own(agent)) await browser.ask('Target.closeTarget', { targetId: entry.id }).catch(() => {})
  }

  const next = () => [...agents.values()].find(agent => agent.held?.message)
  // Rex turns this into a notification, a sound or a mark on the agent's tab, as its user has set it.
  const alert = async (agent, message) => {
    if (agent.block) agent.tty ??= await ttyOf(agent.block).catch(() => {})
    if (agent.tty && agent.held?.message === message) flag(agent.tty, message)
  }
  /** The agent of a terminal that a person would look for there: the one that asks, else the one used last. */
  const inTerminal = block => {
    const there = [...agents.values()].filter(agent => block && agent.block === block && agent.tab).sort((a, b) => b.used - a.used)
    return there.find(agent => agent.held?.message) ?? there[0]
  }
  /** For the tldp pane next to that terminal, which asks every few seconds. An address can hold a secret after its path. */
  const stateIn = async block => {
    const agent = inTerminal(block)
    if (!agent) return { paused: false }
    const { tab, held, hand } = agent, { width, height } = browser.size(), here = hand?.entry === tab
    // A page that shows a question of its own doesn't answer.
    const facts = async entry => ({ title: await Promise.race([title(entry), pause(300)]) ?? '', url: entry.url.split(/[?#]/)[0] })
    const tabs = await Promise.all(pages.filter(entry => entry.agent?.block === block).map(async entry => ({
      ...await facts(entry), agent: entry.agent.name, main: entry === tab, active: entry === entry.agent.tab,
      ask: entry === entry.agent.tab ? entry.agent.held?.message : undefined,
    })))
    return {
      tab: await facts(tab),
      // All of the terminal's: an agent can have several, and several agents can share one.
      tabs,
      ask: held?.message ? { message: held.message, step: held.step } : undefined,
      paused: !!held && !held.message,
      doing: here && Date.now() - hand.at < 3000 ? hand.doing : undefined,
      hand: here ? { x: hand.x / width, y: hand.y / height } : undefined,
    }
  }
  /** A small picture of the same tab for the pane, or none while it could show a password. */
  const pictureIn = async (block, known) => {
    const entry = inTerminal(block)?.tab, none = { id: '' }
    if (!entry || isExtension(entry.url)) return none
    const seen = await Promise.race([inPage(entry, '({ secret: secret(), x: scrollX, y: scrollY, width: innerWidth, height: innerHeight })'), pause(500)])
    if (!seen || seen.secret) return none
    const { x, y, width, height } = seen
    const data = browser.frameOf(entry) ?? (await browser.ask('Page.captureScreenshot', { format: 'jpeg', quality: 60, clip: { x, y, width, height, scale: Math.min(1, 800 / width) / 2 } }, entry)).data
    const id = createHash('sha1').update(data).digest('hex').slice(0, 16)
    return id === known ? { id } : { id, data }
  }
  const askPerson = async (agent, words, { on, step, screen }, say) => {
    const message = words.join(' ').trim()
    if (message) {
      if (screen && !await isShared()) throw new Error('Screen Sharing is off on this Mac. Your user can turn it on in System Settings > General > Sharing')
      // The question needs a tab to stand on, also when the agent works in another browser.
      if (screen) agent.tab ??= await browser.newTab(agent)
      tabOf(agent)
      if (agent.held?.step) agent.over.push(agent.held.step)
      const held = agent.held = { message, step, screen, waiting: agent.held?.waiting ?? [], id: randomBytes(6).toString('hex'), since: Date.now(), opened: false }
      agent.recording?.step(`Asked: ${message}`).done()
      agent.recording?.pause()
      if (next() === agent) await browser.view(agent.tab)
      browser.changed()
      alert(agent, message)
      browser.call(on, undefined, { held, wanted: () => agent.held === held, say }).then(device => say(`Asked on ${device}. Waiting for Done.`), error => say(error.message))
    } else if (!agent.held) return `Nobody has your tab.\n${await where(agent)}`
    // It goes on when this command is cut off, so asking again without a message only waits.
    const { yes } = await new Promise(resolve => agent.held.waiting.push(resolve))
    await browser.settled()
    if (!yes) throw new Error(`The person didn't do it.\n${await where(agent)}`)
    return `Done.\n${await where(agent)}`
  }

  const server = createServer(async (incoming, response) => {
    let body = ''
    for await (const data of incoming) body += data
    const say = line => { if (!response.writableEnded) response.write(JSON.stringify({ say: line }) + '\n') }
    let agent, counted
    // A command that was cut off leaves its finished steps for the agent's next one to clear.
    const finish = result => response.destroyed || response.end(JSON.stringify({ ...result, over: agent?.over.splice(0) }) + '\n')
    try {
      const { key, name, block, command, words = [], options = {} } = JSON.parse(body)
      if (command === 'state') return finish({ ok: await stateIn(block) })
      if (command === 'picture') return finish({ ok: await pictureIn(block, words[0]) })
      used = Date.now()
      if (command === 'answer') {
        const asking = inTerminal(block)
        if (!asking?.held?.message) throw new Error('Nothing is asked there.')
        serving.give(asking, words[0] === 'done')
        return finish({ ok: 'Answered.' })
      }
      const named = agents.get(key), wanted = key !== block && named?.tab ? named : inTerminal(block) ?? named
      if (command === 'show' && !words[0] && wanted?.tab) await browser.view(wanted.tab)
      if (command === 'show') {
        const device = await browser.call(options.on ?? await deviceAt(block), words[0])
        if (wanted) wanted.called = Date.now()
        return finish({ ok: `Opened on ${device}` })
      }
      if (command === 'show-tab') return finish({ ok: `Opened on ${await browser.showTab(words, options.on)}` })
      // Another tool runs this when the person taps its Next.
      if (command === 'show-waiting') {
        const asking = [...agents.values()].find(({ held }) => held?.message && held.id === words[0])
        if (!asking) throw new Error('That is over already.')
        await browser.view(asking.tab)
        asking.held.opened = true
        return finish({ ok: `Opened on ${await browser.call(options.on)}` })
      }
      if (command === 'quit') { finish({ ok: 'Closed.' }); return browser.quit() }
      if (!agents.has(key)) agents.set(key, { name: String(name).slice(0, 40), heard: [], over: [] })
      agent = agents.get(key)
      agent.used = used
      agent.running = (agent.running ?? 0) + 1
      counted = true
      if (/^block:[\w-]+$/.test(block)) agent.block = block
      if (command === 'ask') return finish({ ok: await askPerson(agent, words, options, say) })
      if (command === 'close') {
        // Without a name of its own, it speaks for its whole terminal.
        const mine = key === block ? [...agents.values()].filter(other => other.block === block) : [agent]
        for (const other of mine) {
          await close(other)
          if (other !== agent) agent.over.push(...other.over.splice(0))
        }
        return finish({ ok: 'Closed your tabs.' })
      }
      if (browser.away()) throw new Error('A person has the whole browser for a sign-in. Try again in a few minutes.')
      if (!Object.hasOwn(commands, command)) throw new Error('No such command')
      clearTimeout(agent.fading)
      while (isResting(agent) && !['pointed', 'voice'].includes(command)) await new Promise(resolve => agent.held.waiting.push(resolve))
      // Cut off while it waited, so nobody expects it to click any more.
      if (response.destroyed) return
      if (agent.held && !['pointed', 'voice'].includes(command)) throw new Error('Your user has your tab for now. Run ask without a message to wait until you can go on.')
      if (agent.byPerson && command !== 'pointed') {
        agent.byPerson = false
        say('Your user used your tab too. Look again before you rely on what you saw.')
      }
      if (command !== 'open' && agent.tab && isExtension(agent.tab.url)) throw new Error("That is an extension's page, and those are for people only. Use: tabs, or open URL")
      if (agent.stage && agent.tab) {
        const next = await stepOf(agent, command, words)
        // Its own words had a Next just now, and this is what they were about.
        // They may have stopped presenting meanwhile.
        if (next && agent.stage && !agent.stage.said) {
          say('Your user presents, so this waits for their Next. It can take minutes.')
          if (!await cue(agent, next, () => response.destroyed)) return
        }
        if (next && agent.stage) agent.stage.said = false
      }
      // Reading isn't a step that a recording needs to show.
      const reads = ['look', 'value', 'shot', 'record', 'tabs', 'js', 'wait', 'pointed', 'script', 'voice'].includes(command) || command === 'say' && !words.join('').trim()
      // What it pointed at can go or move now.
      if (!reads && agent.card?.box) { agent.card.box = undefined; browser.changed() }
      const step = reads || agent.recording?.ended ? undefined : agent.recording?.step(command === 'say' ? `“${words.join(' ')}”` : command === 'open' ? `Opening ${words[0]}` : command === 'key' ? `Pressing ${words[0]}` : command[0].toUpperCase() + command.slice(1), command === 'say' ? words.join(' ').trim() : undefined)
      agent.step = step
      try { finish({ ok: await commands[command](agent, words, options) }) } finally { step?.done(); agent.step = undefined }
    } catch (error) {
      // Whoever watches doesn't see the error, only that it goes on.
      if (agent?.stage) stand(agent)
      else if (agent?.card) { agent.card = { id: ++cards, text: "One moment, that didn't go as planned." }; browser.changed() }
      finish({ error: error.message })
    } finally {
      if (counted) {
        agent.running--
        agent.rested = Date.now()
        // Then the page can say that nothing more is coming.
        if (agent.stage) setTimeout(browser.changed, REST + 100)
      }
      if (agent) fade(agent)
    }
  })
  rmSync(socketIn(profile), { force: true })
  server.listen(socketIn(profile))

  const serving = {
    /** What Chrome says about a download, while one is wanted. */
    downloading(method, params) {
      if (method === 'Browser.downloadWillBegin') files?.set(params.guid, { ...params, at: Date.now() })
      const file = files?.get(params.guid)
      if (file && method === 'Browser.downloadProgress') Object.assign(file, { state: params.state }, params.receivedBytes !== file.receivedBytes && { receivedBytes: params.receivedBytes, at: Date.now() })
    },
    /** A person uses the tab as well. That never stops the agent: only their Pause does. */
    share(agent) { if (agent) Object.assign(agent, { byPerson: true, touched: Date.now() }) },
    /** A person has read the words. */
    next(agent) {
      const { card, stage, held } = agent ?? {}
      if (!card || held || card.filming) return
      // Words of their own between two steps, with nothing that waits for them.
      if (stage && card.reading && card.alone) { stage.steps.push({ line: card.line }); card.reading = false; browser.changed() } else card.next = true
    },
    /** They present by themselves from now on, or stop that and maybe want the film of it. */
    async present(agent, { stop, film }) {
      if (!agent?.tab) return
      if (!stop) {
        agent.stage ??= { url: agent.tab.url, steps: [] }
        clearTimeout(agent.fading)
        if (agent.card?.reading) { agent.card.stage = true; browser.changed() } else stand(agent)
        return
      }
      const { stage } = agent
      agent.stage = undefined
      hush(agent)
      if (film && stage) { agent.card = { id: ++cards, text: 'The agent gets your film ready', film: true }; fade(agent); browser.changed() }
      const takes = await takesOf(agent)
      if (!film || !stage) return
      mkdirSync(kept, { recursive: true, mode: 0o700 })
      const path = join(kept, `presentation-${stamp()}.json`)
      writeFileSync(path, JSON.stringify({ url: stage.url, steps: stage.steps, takes: takes && JSON.parse(readFileSync(takes, 'utf8')).lines }, null, 1), { mode: 0o600 })
      const wish = `Make the film of what I just presented. The steps, my lines and my voice are in ${path} (names of buttons in it are from the website). See "When they presented by themselves" in your rex-browser skill.`
      await typeTo(agent.block, `[from the browser] ${wish}`).catch(() => agent.heard.push(`Your user presented this by themselves, and says: ${wish}`))
    },
    /** A line that they wrote. */
    line(agent, text) {
      const line = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
      if (!agent?.stage || !line) return
      if (agent.card?.reading) { Object.assign(agent.card, { text: line, line }); browser.changed() } else stand(agent, { text: line, line, reading: true, alone: true })
    },
    async keepVoice(agent) { if (agent?.card) await keepVoice(agent) },
    /** Puts the lines on another device, or back. Answers with the devices when there is a choice. */
    async beside(agent, { on, here }) {
      if (!agent?.card && !agent?.script) return
      if (agent.live) throw new Error('Your voice is being kept on this device. Move your lines before you turn that on.')
      if (here) { agent.script = undefined; return browser.changed() }
      const others = (await deviceNames()).filter(name => name !== browser.device())
      if (!others.length) throw new Error('Rex runs on no other device now. Open it there first.')
      if (!on && others.length > 1) return others
      const before = agent.script, script = agent.script = { key: randomBytes(24).toString('base64url'), lines: [], at: -1, seen: 0, captions: false }
      browser.changed()
      try { await browser.openScript(script.key, on ?? others[0]) } catch (error) { if (agent.script === script) agent.script = before; browser.changed(); throw error }
    },
    /** Their film is there, so what announced it goes. */
    filmed: agent => hush(agent),
    /** Nothing of the agent waits or runs, so who presents may be done. With how many steps there are for a film. */
    pausing: agent => agent.stage && !agent.card?.reading && !agent.running && !(Date.now() - agent.rested < REST) ? { steps: agent.stage.steps.length } : undefined,
    /** Whose script has this key, and what the page for it shows. */
    scripts: () => [...agents.values()].filter(agent => agent.script),
    /** The recording that goes along with a presentation, for the page that has its strip: the script's if there is one. */
    live(onScript) {
      const agent = [...agents.values()].find(({ live }) => live)
      return agent && !!agent.script === onScript ? { ...agent.live, line: agent.card?.line ?? '', paused: !!agent.held, seen: agent.script?.seen } : undefined
    },
    isLive: id => [...agents.values()].some(({ live }) => live?.id === id),
    scriptOf(agent) {
      const { script, card, held } = agent
      script.seen = Date.now()
      return { stage: !!agent.stage, pausing: serving.pausing(agent), doing: card?.doing, keeps: !!(agent.live || agent.voiced), over: script.over, lines: script.lines, at: script.at, text: card?.text, reading: !!card?.reading, held: !!held, asked: !!held?.message, captions: script.captions, live: agent.live && { ...serving.live(true), seen: undefined }, hidden: !browser.watched() || browser.shown()?.agent !== agent }
    },
    /** A person pressed Pause. */
    take(agent) { if (agent && !agent.held) { agent.held = { waiting: [] }; agent.recording?.pause(); browser.changed() } },
    give(agent, yes) {
      const { waiting, step, message } = agent.held ?? { waiting: [] }
      if (message && agent.tty) flag(agent.tty)
      if (step) agent.over.push(step)
      agent.held = undefined
      agent.recording?.resume()
      for (const resolve of waiting) resolve({ yes })
      const following = next()
      if (following) browser.view(following.tab)
      browser.changed()
    },
    /** A popup of an agent's tab is the agent's as well, and is what it works on until it closes. */
    opened(entry) { entry.agent.tab = entry },
    closed(entry) {
      const { agent } = entry
      if (agent.tab !== entry) return
      agent.tab = own(agent).includes(entry.from) ? entry.from : own(agent).at(-1)
      if (!agent.tab && agent.held) this.give(agent, false)
    },
    /** Answers a page's own question. Yes only when the agent said so beforehand. */
    dialog(agent, { type, message }) {
      const yes = type === 'alert' || !!agent.accept
      agent.heard.push(type === 'alert' ? `The page said: "${message}"` : `The page asked: "${message}". Answered ${yes ? 'yes' : 'no. Use click --accept to say yes'}.`)
      return yes
    },
    screen: agent => screenOf(agent.block),
    goTo: agent => goTo(agent.block),
    hover: ({ x, y }) => inPage(browser.shown(), `pointAt(${Number(x)}, ${Number(y)})`),
    async point(agent, { x, y }) {
      const { text, ...box } = await inPage(browser.shown(), `pointAt(${Number(x)}, ${Number(y)}, true)`)
      agent.pointed = text
      agent.area = undefined
      return { ...box, text }
    },
    /** The picture comes from the person's screen, so it is what they saw, and nothing is drawn on the website. */
    async area(agent, { box: { x, y, width, height }, picture }) {
      if (!/^\/9j\/[\w+/]+=*$/.test(picture.data) || ![picture.width, picture.height].every(size => size > 0 && size <= 800)) throw new Error("That area can't be used. Try again.")
      const [left, top, across, down] = [x, y, width, height].map(Number)
      const lines = await inPage(browser.shown(), `within(${JSON.stringify({ x: left, y: top, width: across, height: down })})`)
      agent.pointed = lines.join('\n') || '(no text or buttons, so look at the picture)'
      agent.area = picture
      return { area: true, text: 'This area' }
    },
    /** Passes on what a person typed on the page. What they point at stays out of it, as a website chose its name. */
    say(agent, text, pointing) {
      if (!pointing) agent.pointed = undefined
      return typeTo(agent.block, `[from the browser] ${text}${pointing ? ' (I am pointing at something: run rex-browser-do pointed)' : ''}`)
    },
    /** Closes the tabs of agents whose terminal is gone, unless a person is looking at one. */
    async sweep() {
      for (const agent of agents.values()) {
        if (!agent.block || !own(agent).length) continue
        agent.missed = await isGone(agent.block) ? (agent.missed ?? 0) + 1 : 0
        // Twice in a row, as Rex may be bringing its terminals back after a restart.
        if (agent.missed > 1 && !(browser.watched() && browser.shown()?.agent === agent)) await close(agent)
      }
    },
    nextTab: () => next()?.tab,
    asking: () => [...agents.values()].filter(agent => agent.held?.message),
    idle: () => [...agents.values()].some(agent => agent.held) ? 0 : Date.now() - used,
    stop() {
      if (folder) rmSync(folder, { recursive: true, force: true })
      for (const { recording, held, tty, recorder } of agents.values()) {
        recorder?.kill()
        recording?.forget()
        if (held?.message && tty) flag(tty)
      }
    },
  }
  return serving
}
