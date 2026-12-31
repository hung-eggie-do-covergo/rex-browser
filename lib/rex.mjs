import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const run = (program, args, env) => promisify(execFile)(program, args, { timeout: 10_000, env: { ...process.env, ...env } }).then(({ stdout }) => stdout)
const rex = (...args) => run('rex', args)
/** Rex only finds a terminal from within its own session, and the browser may have been started in another. */
const rexAt = (block, ...args) => run('rex', args, { REX_BLOCK: block })
let last

/**
 * The Rex terminal that shows this agent, if any. A Claude session in the background has the REX_BLOCK of whichever
 * terminal started its helper, often another agent's, so for those it is the terminal of the session that shows it.
 */
export async function blockHere() {
  const { REX_BLOCK, CLAUDE_JOB_DIR, CLAUDE_CONFIG_DIR = join(homedir(), '.claude') } = process.env
  if (!REX_BLOCK || !CLAUDE_JOB_DIR) return REX_BLOCK
  try {
    const folder = join(CLAUDE_CONFIG_DIR, 'sessions'), files = readdirSync(folder).filter(name => name.endsWith('.json'))
    const shows = files.map(name => JSON.parse(readFileSync(join(folder, name), 'utf8'))).find(({ parkedJobId }) => parkedJobId === basename(CLAUDE_JOB_DIR))
    return / REX_BLOCK=(block:[\w-]+)/.exec(await run('ps', ['eww', '-o', 'command=', '-p', shows.pid]))?.[1]
  } catch { }
}

const plain = text => text.toLowerCase().replaceAll('’', "'")
export const isNamed = (label, wanted) => plain(label).includes(plain(wanted))

/** The devices that run Rex now, the one that connected last first. */
async function connected() {
  const listed = JSON.parse(await rex('client', 'ls', '--json').catch(() => { throw Object.assign(new Error('Rex is not running here'), { nobody: true }) }))
  return (listed.clients ?? listed).filter(({ connection_state, info }) => connection_state === 'connected' && info?.label)
    .sort((a, b) => b.connected_at.localeCompare(a.connected_at))
}
export const deviceNames = async () => [...new Set((await connected()).map(({ info }) => info.label))]

/** The device to use: the one named, else the last one used, else the one that connected last. */
async function deviceFor(wanted) {
  const devices = await connected()
  const device = wanted ? devices.find(({ info }) => plain(info.label) === plain(wanted)) ?? devices.find(({ client_id, info }) => client_id.endsWith(wanted) || isNamed(info.label, wanted))
    : devices.find(({ info }) => info.label === last) ?? devices[0]
  if (!device) throw Object.assign(new Error(wanted ? `${wanted} is not connected to Rex` : 'No device is connected to Rex'), { nobody: !devices.length })
  return device
}

/** The device a person uses this terminal on: Rex gives a terminal to the one they turn to. Undefined when it can't tell. */
export async function deviceAt(block) {
  try {
    const { owner } = JSON.parse(await rexAt(block, 'block', 'inspect', block, '--json')).block
    if (owner) return (await deviceFor(owner)).info.label
  } catch { }
}

export const nameOf = async wanted => (await deviceFor(wanted)).info.label
export const lastUsed = () => last

/** Opens a link on a device through Rex, and returns the device's name. The page can't know that, so the link ends in it. */
export async function openBeside(link, wanted) {
  const device = await deviceFor(wanted)
  await rex('-C', device.client_id, 'do', 'client.url.open', `url=${link}#on=${encodeURIComponent(device.info.label)}`).catch(() => { throw new Error(`Rex couldn't open it on ${device.info.label}. Is Remote Control on there?`) })
  return device.info.label
}
/** The same for the browser itself, which opens there again next time. */
export async function openOn(link, wanted) {
  last = await openBeside(link, wanted)
  return last
}

/** Closes what Rex opened to reach this port, as it would keep that after the browser quits. */
export async function closeForwards(port) {
  const listed = JSON.parse(await rex('forward', 'ls', '-A', '--json')), mine = [`localhost:${port}`, `127.0.0.1:${port}`]
  const ours = (listed.forwards ?? listed).filter(({ connect, direction }) => direction === 'local' && mine.includes(connect))
  await Promise.all(ours.map(({ block_id }) => rexAt(block_id, 'forward', 'close', block_id)))
}

const processes = async block => JSON.parse(await rexAt(block, 'block', 'call', '-b', block, 'process'))

/** The device file of the terminal that an agent runs in. */
export async function ttyOf(block) {
  const tty = (await run('ps', ['-o', 'tty=', '-p', (await processes(block)).child.pid])).trim()
  if (/^ttys\d+$/.test(tty)) return `/dev/${tty}`
}

/** Whether a terminal was closed. When Rex itself doesn't answer, nobody knows, so that is a no. */
export const isGone = block => rexAt(block, 'block', 'inspect', block, '--json').then(() => false, error => error.code === 3)

/** Shows in Rex that the agent in this terminal waits for its user, and why. Without a message, that it no longer does. */
export function flag(tty, message) {
  const coded = text => Buffer.from(text.replace(/\p{C}+/gu, ' ').slice(0, 400)).toString('base64')
  const report = message ? `state=blocked:id=rex-browser:app=rex-browser:title=${coded('Browser')}:msg=${coded(message)}` : 'state=clear:id=rex-browser'
  try { writeFileSync(tty, `\x1b]7501;${report}\x1b\\`) } catch { }
}

/** The last lines on an agent's terminal, as HTML for its colours. */
export const screenOf = async block => (await rexAt(block, 'capture', '-b', block, '--trim', '--format=html')).trimEnd().split('\n').slice(-80).join('\n')

/** Types a line into an agent's terminal. */
export async function typeTo(block, text) {
  const { foreground } = await processes(block)
  // An agent that has quit leaves a shell, which would run the text as a command.
  if (!foreground || /^-?(ba|z|fi|da|k|tc|c|nu)?sh$|^nu$/.test(foreground.name)) throw new Error('No agent is running in that terminal any more.')
  await rexAt(block, 'send', '-b', block, '--', text.replace(/\p{C}+/gu, ' ').slice(0, 2000))
  await rexAt(block, 'send-key', '-b', block, 'enter')
}

/** Brings an agent's terminal to the front in Rex, on the person's device. */
export async function goTo(block) {
  const device = await deviceFor(), { session_id, window_id } = JSON.parse(await rexAt(block, 'whoami', '--json'))
  await rexAt(block, 'focus', block)
  await rex('-C', device.client_id, 'do', 'session.select', `session_id=${session_id}`, `window_id=${window_id}`)
}
