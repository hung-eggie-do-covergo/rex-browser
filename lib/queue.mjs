// What waits for a person in any tool that opens pages on their device. Each tool keeps a small file for each of its own requests in a
// shared folder and reads those of the others, so that pages open one after another and never on top of what the person is doing.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const APP = 'rex-browser', IN_USE = 'in-use', MINUTE = 60_000
const APPS = [APP, 'rex-recorder', 'rex-dailies']
export const PROFILE = join(homedir(), 'Library/Application Support/rex-browser/profile')
// The server keeps the PATH of whichever agent started it, and that may lack these.
process.env.PATH = [process.env.PATH, dirname(process.argv[1]), join(homedir(), '.local/bin')].join(':')

const nameOf = ({ app, id }) => `${app}-${id}.json`
const before = (a, b) => a.since - b.since || (nameOf(a) < nameOf(b) ? -1 : 1)

/** Whether this request may open a page by itself: the person isn't busy elsewhere, and nothing older still has to open. */
export const isTurn = (all, me, now = Date.now()) => all.every(one => {
  if (one.app === APP && (one.id === me.id || one.id === IN_USE)) return true
  // One that couldn't open is `opened` too, and comes after all that didn't have their turn.
  const first = one.id !== IN_USE && !one.opened && (me.opened || before(one, me) < 0)
  return !first && one.active + MINUTE <= now
})

/** This browser's place in the queue. Only the usual profile has one, as the other tools can't reach another. */
export function joinQueue(profile) {
  const { REX_WAITING_HOME } = process.env, joined = REX_WAITING_HOME || resolve(profile) === PROFILE
  const folder = REX_WAITING_HOME || join(homedir(), 'Library/Application Support/rex-waiting'), written = new Map()
  const files = () => {
    let names = []
    try { names = joined ? readdirSync(folder).filter(name => name.endsWith('.json')) : [] } catch { }
    return names.flatMap(name => {
      try { return [{ ...JSON.parse(readFileSync(join(folder, name), 'utf8')), path: join(folder, name), fresh: Date.now() - statSync(join(folder, name)).mtimeMs < MINUTE }] } catch { return [] }
    })
  }
  const read = () => files().filter(({ fresh, app, id, title, since, active }) => fresh && APPS.includes(app) && /^\w[\w-]*$/.test(id) && typeof title === 'string' && [since, active].every(Number.isFinite))
  for (const { app, fresh, path } of files()) if (app === APP && !fresh) rmSync(path, { force: true })
  return {
    isTurn: me => isTurn(read(), { ...me, app: APP }),
    others: () => read().filter(({ app, id }) => app !== APP && id !== IN_USE).map(({ app, id, title, from, since }) => ({ app, id, title: title.slice(0, 200), from: String(from ?? '').slice(0, 60), since })),
    /** Makes the files what `requests` says. Whole and again every 15 seconds, as that shows this browser still runs. */
    write(requests, busy) {
      if (!joined) return
      const next = [...requests, ...busy ? [{ id: IN_USE, title: '', from: '', since: 0, active: busy, opened: true }] : []].map(one => ({ app: APP, ...one }))
      // The queue is a help, never a reason to fail.
      try {
        for (const name of written.keys()) if (!next.some(one => nameOf(one) === name)) { rmSync(join(folder, name), { force: true }); written.delete(name) }
        for (const one of next) {
          const name = nameOf(one), last = written.get(name), rest = JSON.stringify({ ...one, active: 0 })
          if (last?.rest === rest && Date.now() - last.at < 15_000 && one.active - last.active < 15_000) continue
          mkdirSync(folder, { recursive: true, mode: 0o700 })
          const draft = join(folder, `.${name}.new`)
          writeFileSync(draft, JSON.stringify(one), { mode: 0o600 })
          renameSync(draft, join(folder, name))
          written.set(name, { rest, at: Date.now(), active: one.active })
        }
      } catch { }
    },
  }
}
