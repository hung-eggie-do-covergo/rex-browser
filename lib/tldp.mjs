import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const HOME = process.env.TLDP_HOME ?? join(homedir(), '.agent_scratchpad')

/** The tldp pane of the agent in this terminal, if it has one. tldp has no command that tells. */
export function paneHere() {
  const { REX_BLOCK: block } = process.env
  if (!block) return
  try {
    return readdirSync(HOME).flatMap(name => {
      const file = join(HOME, name, '.agent.json')
      try { return readFileSync(file, 'utf8').includes(block) ? [{ name, at: statSync(file).mtimeMs }] : [] } catch { return [] }
    }).sort((a, b) => b.at - a.at)[0]?.name
  } catch { }
}

export const folderOf = pane => join(HOME, pane)

// It also exits with an error when the step is saved but nobody listens, so only the output counts.
const tldp = (...args) => promisify(execFile)('tldp', args, { timeout: 5000 }).catch(error => error).then(({ stdout }) => stdout ?? '')

/** Adds a step that waits for the user. Resolves to its id, or undefined: a pane is a help, never a reason to fail. */
export const waitFor = async (pane, text, open) =>
  /^\^(\w+)/m.exec(await tldp('step', pane, 'add', text, '--section', 'Waiting on', '--you', ...open ? ['--open', open] : []))?.[1]

export const over = (pane, id) => tldp('step', pane, 'remove', id)

/** What the agent of a terminal is on, and what waits for its user. Nothing without a pane, or with a tldp that can't tell. */
export const stepsAt = async block => { try { return JSON.parse(await tldp('state', '--at', block)) } catch { } }
