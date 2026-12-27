import { constants, cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ID = 'nngceckbapebfimnlniiiahkandclblb'
const INSTALLED = join(homedir(), 'Library/Application Support/Google/Chrome/Default/Extensions', ID)

const ORIGIN = `chrome-extension://${ID}/`
export const VAULT_URL = `${ORIGIN}popup/index.html?uilocation=popout`
export const isBitwarden = url => url.startsWith(ORIGIN)
export const WELCOME_URL = 'https://bitwarden.com/browser-start'

/**
 * Copies the extension's code from the everyday Chrome, never its data, and returns the folder to load.
 * A copy, because Chrome deletes the old version when it updates, and refuses to load its _metadata folder.
 */
export function bitwardenFolder(cache) {
  const versions = existsSync(INSTALLED) ? readdirSync(INSTALLED).filter(name => /^\d/.test(name)) : []
  const version = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
  if (!version) return
  // The same path every time, so Chrome sees an update and not a new extension.
  const folder = join(cache, 'bitwarden'), marker = join(folder, `.${version}`)
  if (existsSync(marker)) return folder
  const fresh = `${folder}.new`
  rmSync(fresh, { recursive: true, force: true })
  mkdirSync(cache, { recursive: true, mode: 0o700 })
  cpSync(join(INSTALLED, version), fresh, {
    recursive: true, mode: constants.COPYFILE_FICLONE, filter: path => !path.endsWith('/_metadata') && !path.endsWith('.map'),
  })
  mkdirSync(join(fresh, `.${version}`))
  rmSync(folder, { recursive: true, force: true })
  renameSync(fresh, folder)
  return folder
}
