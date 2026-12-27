import { rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { join } from 'node:path'
import { toUrl } from './bar.mjs'
import { isExtension } from './extensions.mjs'
import { keyEvents, textEvents } from './keys.mjs'
import { LOOK } from './look.mjs'

const WORLD = 'rex-browser'
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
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
 * Lets agents use the browser. Each has tabs of its own, and none may touch a tab while a person has it.
 * `browser` is what the web version offers: pages, newTab, view, front, send, tell, shown, changed, call and quit.
 */
export function serveAgents(profile, browser) {
  const { pages, send, tell } = browser
  const agents = new Map()
  let used = Date.now()

  const own = agent => pages.filter(entry => entry.agent === agent)
  const tabOf = agent => {
    if (!agent.tab) throw new Error('You have no tab yet. Start with: open URL')
    return agent.tab
  }
  const title = async entry => (await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, entry))?.result?.value ?? ''
  const where = async agent => {
    const heard = agent.heard.splice(0)
    if (!agent.tab) return [...heard, 'You have no tab open.'].join('\n')
    return [...heard, `${await title(agent.tab) || 'No title'} — ${agent.tab.url}`].join('\n')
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
  const show = (entry, doing, at) => { if (entry === browser.shown()) tell({ hand: { ...at, doing } }) }
  const click = async (entry, { x, y }, doing) => {
    show(entry, doing, { x, y })
    const mouse = { x, y, button: 'left', clickCount: 1 }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, entry)
    // Not awaited: a page's own dialog would hold up the answer.
    send('Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed', buttons: 1 }, entry)
    send('Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased', buttons: 0 }, entry)
  }
  const target = async (entry, words) => {
    if (!Number(words[0])) throw new Error('Give the number that look shows')
    return inPage(entry, `aim(${Number(words[0])})`)
  }
  const type = async (entry, text) => {
    for (const [method, params] of text.length > 200 ? [['Input.insertText', { text }]] : textEvents(text)) await send(method, params, entry)
  }

  const commands = {
    async open(agent, [typed], { new: another }) {
      const url = toUrl(typed ?? '')
      if (!url) throw new Error('Not a web address')
      if (another || !agent.tab) agent.tab = await browser.newTab(agent)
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
    async click(agent, words, { accept }) {
      const entry = tabOf(agent), at = await target(entry, words)
      agent.accept = accept
      await click(entry, at, `Clicking ${at.name}`)
      await settle(agent)
      agent.accept = false
      return where(agent)
    },
    async type(agent, words, { enter }) {
      const entry = tabOf(agent), number = /^\d+$/.test(words[0]) && words.length > 1 ? words.shift() : undefined, text = words.join(' ')
      if (number) {
        const at = await target(entry, [number])
        if (at.select) {
          show(entry, `Choosing in ${at.name}`, at)
          await inPage(entry, `choose(${number}, ${JSON.stringify(text)})`)
          await settle(agent)
          return where(agent)
        }
        await click(entry, at, `Typing in ${at.name}`)
        for (const [method, params] of keyEvents({ key: 'a', modifiers: 2 })) await send(method, params, entry)
      }
      await type(entry, text)
      if (enter) for (const [method, params] of keyEvents({ key: 'Enter', modifiers: 0 })) send(method, params, entry)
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
    async js(agent, words) {
      const { result, exceptionDetails } = await browser.ask('Runtime.evaluate', { expression: words.join(' '), returnByValue: true, awaitPromise: true, userGesture: true }, tabOf(agent))
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return typeof result.value === 'string' ? result.value : JSON.stringify(result.value) ?? result.description ?? 'undefined'
    },
    async wait(agent, words, { seconds }) {
      const entry = tabOf(agent), text = words.join(' ')
      for (let left = (Number(seconds) || 20) * 4; left > 0; left--) {
        if (agent.held) throw new Error('A person has your tab.')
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
      const lines = await Promise.all(own(agent).map(async (entry, i) => `${entry === agent.tab ? '*' : ' '} ${i + 1}  ${await title(entry) || 'No title'} — ${entry.url}`))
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
    async close(agent) {
      for (const entry of own(agent)) await browser.ask('Target.closeTarget', { targetId: entry.id }).catch(() => {})
      return 'Closed your tabs.'
    },
  }

  const next = () => [...agents.values()].find(agent => agent.held?.message)
  const askPerson = async (agent, words, { on }, say) => {
    const message = words.join(' ').trim()
    if (message) {
      tabOf(agent)
      agent.held = { message, waiting: agent.held?.waiting ?? [] }
      if (next() === agent) await browser.view(agent.tab)
      browser.changed()
      browser.call(on, () => agent.held?.message === message).then(device => say(`Asked on ${device}. Waiting for Done.`), error => say(error.message))
    } else if (!agent.held) return `Nobody has your tab.\n${await where(agent)}`
    // It goes on when this command is cut off, so asking again without a message only waits.
    const { yes } = await new Promise(resolve => agent.held.waiting.push(resolve))
    if (!yes) throw new Error(`The person didn't do it.\n${await where(agent)}`)
    return `Done.\n${await where(agent)}`
  }

  const server = createServer(async (incoming, response) => {
    let body = ''
    for await (const data of incoming) body += data
    const say = line => { if (!response.writableEnded) response.write(JSON.stringify({ say: line }) + '\n') }
    const finish = result => response.end(JSON.stringify(result) + '\n')
    try {
      const { key, name, command, words = [], options = {} } = JSON.parse(body)
      used = Date.now()
      if (command === 'show' && !words[0] && agents.get(key)?.tab) await browser.view(agents.get(key).tab)
      if (command === 'show') return finish({ ok: `Opened on ${await browser.call(options.on, undefined, words[0])}` })
      if (command === 'quit') { finish({ ok: 'Closed.' }); return browser.quit() }
      if (!agents.has(key)) agents.set(key, { name: String(name).slice(0, 40), heard: [] })
      const agent = agents.get(key)
      if (command === 'ask') return finish({ ok: await askPerson(agent, words, options, say) })
      if (!Object.hasOwn(commands, command)) throw new Error('No such command')
      if (agent.held) throw new Error('A person has your tab. Run ask without a message to wait until you get it back.')
      if (command !== 'open' && agent.tab && isExtension(agent.tab.url)) throw new Error("That is an extension's page, and those are for people only. Use: tabs, or open URL")
      finish({ ok: await commands[command](agent, words, options) })
    } catch (error) { finish({ error: error.message }) }
  })
  rmSync(socketIn(profile), { force: true })
  server.listen(socketIn(profile))

  return {
    /** A person touched the tab, so the agent has to wait. */
    take(agent) { if (agent && !agent.held) { agent.held = { waiting: [] }; browser.changed() } },
    give(agent, yes) {
      const { waiting } = agent.held ?? { waiting: [] }
      agent.held = undefined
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
    asking: () => [...agents.values()].filter(agent => agent.held?.message).length,
    idle: () => [...agents.values()].some(agent => agent.held) ? 0 : Date.now() - used,
  }
}
