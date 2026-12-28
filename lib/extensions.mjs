import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const STORE_URL = 'https://chromewebstore.google.com/category/extensions'
export const isStore = url => url.startsWith('https://chromewebstore.google.com/')
const SERVICE = 'https://clients2.google.com/service/update2/crx'
const LIMIT = 300 * 2 ** 20
const DAY = 864e5

export const isExtension = url => url.startsWith('chrome-extension://')
/** The extension that a Chrome Web Store page is about, if any. */
export const storeId = url => /^https:\/\/chromewebstore\.google\.com\/detail\/(?:[^/?#]+\/)?([a-p]{32})(?:[/?#]|$)/.exec(url)?.[1]

/**
 * Makes the store's own add and remove buttons call us. Chrome would ask in a window that never shows on the device,
 * and the page would hang until somebody answers it.
 */
export const TAKE_BUTTONS = `(() => {
  const store = globalThis.chrome?.webstorePrivate
  if (!store) return
  store.beginInstallWithManifest3 = (details, done) => { rexBrowserStore(''); done?.('user_cancelled') }
  if (chrome.management) chrome.management.uninstall = (id, options, done) => {
    rexBrowserStore('')
    const callback = [options, done].find(item => typeof item === 'function')
    return callback ? callback() : Promise.resolve()
  }
})()`

const home = profile => join(profile, 'Added Extensions')

function read(folder) {
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8').replace(/^\ufeff/, ''))
  const key = /^__MSG_(.+)__$/.exec(manifest.name)?.[1].toLowerCase()
  let { name } = manifest
  if (key) {
    const messages = JSON.parse(readFileSync(join(folder, '_locales', manifest.default_locale, 'messages.json'), 'utf8').replace(/^\ufeff/, ''))
    name = Object.entries(messages).find(([id]) => id.toLowerCase() === key)?.[1].message ?? name
  }
  return { manifest, name }
}

/** Everything the extension may do, in the manifest's own words. */
const asksOf = manifest => [...new Set([
  ...manifest.permissions ?? [], ...manifest.host_permissions ?? [], ...(manifest.content_scripts ?? []).flatMap(script => script.matches ?? []),
])]

/** The extensions added to this profile. */
export function installed(profile) {
  if (!existsSync(home(profile))) return []
  return readdirSync(home(profile)).filter(id => /^[a-p]{32}$/.test(id)).flatMap(id => {
    const path = join(home(profile), id)
    try {
      const { manifest, name } = read(path), action = manifest.action ?? manifest.browser_action ?? {}
      const icon = manifest.icons?.[96] ?? Object.values(manifest.icons ?? {}).at(-1)
      const start = action.default_popup ?? manifest.options_ui?.page ?? manifest.options_page
      return [{
        id, path, name, version: manifest.version, asks: asksOf(manifest),
        icon: icon && `data:image/png;base64,${readFileSync(join(path, icon), 'base64')}`,
        url: start && new URL(start, `chrome-extension://${id}/`).href,
      }]
    } catch { return [] }
  })
}

/** Asks Chrome to get an extension from the store at its next start. Only such a one is also there when nothing controls Chrome. */
const want = (profile, id) => {
  mkdirSync(join(profile, 'External Extensions'), { recursive: true, mode: 0o700 })
  writeFileSync(join(profile, 'External Extensions', `${id}.json`), JSON.stringify({ external_update_url: SERVICE }))
}

/** Switches on what Chrome got from the store, as its own question never shows on the device. Resolves to those that are on. */
async function switchOn(chrome, ids) {
  const { onEvent } = chrome
  // Else it would be taken for a tab.
  chrome.onEvent = () => {}
  const { targetId } = await chrome.send('Target.createTarget', { url: 'chrome://extensions', background: true })
  await new Promise(resolve => setTimeout(resolve, 500))
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  const expression = `(async () => {
    for (const id of ${JSON.stringify(ids)}) await chrome.management.setEnabled(id, true).catch(() => {})
    return (await chrome.management.getAll()).filter(({ enabled }) => enabled).map(({ id }) => id)
  })()`
  const { result } = await chrome.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId)
  await chrome.send('Target.closeTarget', { targetId })
  chrome.onEvent = onEvent
  return result.value ?? []
}

/** Gets them running in a Chrome that just started, and returns those that are. Before tabs are attached, as it opens one. */
export async function load(chrome, profile) {
  const added = installed(profile), loaded = [], isThere = ({ id }) => existsSync(join(profile, 'Default', 'Extensions', id))
  // The first time, Chrome is still getting them from the store.
  for (let left = 40; left && !added.every(isThere); left--) await new Promise(resolve => setTimeout(resolve, 250))
  const fromStore = added.filter(isThere).map(({ id }) => id), on = fromStore.length ? await switchOn(chrome, fromStore) : []
  for (const extension of added) {
    if (on.includes(extension.id)) loaded.push(extension)
    else await chrome.send('Extensions.loadUnpacked', { path: extension.path }).then(() => loaded.push(extension), () => {})
  }
  return loaded
}

function* fields(buffer) {
  let at = 0
  const number = () => { let value = 0, scale = 1, byte; do { byte = buffer[at++]; value += (byte & 127) * scale; scale *= 128 } while (byte & 128); return value }
  while (at < buffer.length) {
    const tag = number(), length = number()
    if (tag % 8 !== 2) throw new Error('Not an extension package')
    yield [Math.floor(tag / 8), buffer.subarray(at, at += length)]
  }
}

/** Checks that the package is signed with the key its ID is made from, and returns that key and the zip. */
export function unpack(package_, id) {
  if (package_.toString('latin1', 0, 4) !== 'Cr24' || package_.readUInt32LE(4) !== 3) throw new Error('Not an extension package')
  const end = 12 + package_.readUInt32LE(8), zip = package_.subarray(end), header = [...fields(package_.subarray(12, end))]
  const signed = header.find(([field]) => field === 10000)?.[1] ?? Buffer.alloc(0), size = Buffer.alloc(4)
  size.writeUInt32LE(signed.length)
  const data = Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signed, zip])
  for (const [field, proof] of header) {
    if (field !== 2 && field !== 3) continue
    const { 1: key, 2: signature } = Object.fromEntries(fields(proof))
    const made = createHash('sha256').update(key).digest('hex').slice(0, 32).replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit, 16)])
    if (made === id && verify('sha256', data, createPublicKey({ key, format: 'der', type: 'spki' }), signature)) return { key, zip }
  }
  throw new Error('The signature is wrong')
}

const ask = (id, chrome, more) => `${SERVICE}?${more}&prodversion=${chrome}&acceptformat=crx3&x=${encodeURIComponent(`id=${id}&uc`)}`

/** Gets an extension from the Chrome Web Store, without adding it yet. */
export async function download(profile, id, chrome) {
  const response = await fetch(ask(id, chrome, 'response=redirect'), { signal: AbortSignal.timeout(120_000) })
  if (response.status !== 200 || Number(response.headers.get('content-length')) > LIMIT) throw new Error('The store has no package for this Chrome')
  const { key, zip } = unpack(Buffer.from(await response.arrayBuffer()), id)
  const folder = join(home(profile), `${id}.new`), file = `${folder}.zip`
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(home(profile), { recursive: true, mode: 0o700 })
  writeFileSync(file, zip)
  try { execFileSync('/usr/bin/ditto', ['-x', '-k', file, folder], { stdio: 'ignore' }) } finally { rmSync(file) }
  // Chrome refuses this folder in an unpacked extension, and needs the key to give it the store's ID.
  rmSync(join(folder, '_metadata'), { recursive: true, force: true })
  const { manifest, name } = read(folder)
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...manifest, key: key.toString('base64') }))
  return { name, asks: asksOf(manifest) }
}

const move = (profile, id, from, to) => {
  rmSync(join(home(profile), id + to), { recursive: true, force: true })
  renameSync(join(home(profile), id + from), join(home(profile), id + to))
}
export const keep = (profile, id) => { move(profile, id, '.new', ''); want(profile, id) }
export const discard = (profile, id) => rmSync(join(home(profile), `${id}.new`), { recursive: true, force: true })
export const remove = (profile, id) => {
  rmSync(join(home(profile), id), { recursive: true, force: true })
  rmSync(join(profile, 'External Extensions', `${id}.json`), { force: true })
}

/** Puts the updates in place that were downloaded during the last run. Only while Chrome is closed. */
export function applyUpdates(profile) {
  if (!existsSync(home(profile))) return
  for (const { id } of installed(profile)) want(profile, id)
  for (const name of readdirSync(home(profile))) if (name.endsWith('.next')) move(profile, name.slice(0, -5), '.next', '')
}

/** Once a day, downloads new versions for the next start. One that asks for more waits to be added again by hand. */
export async function findUpdates(profile, chrome) {
  const marker = join(home(profile), '.checked'), added = installed(profile)
  if (!added.length || (existsSync(marker) && Date.now() - statSync(marker).mtimeMs < DAY)) return
  writeFileSync(marker, '')
  for (const { id, version, asks } of added) {
    try {
      const answer = await (await fetch(ask(id, chrome, 'response=updatecheck'), { signal: AbortSignal.timeout(20_000) })).text()
      const latest = /<updatecheck[^>]* version="([\d.]+)"/.exec(answer)?.[1]
      if (!latest || latest === version) continue
      const update = await download(profile, id, chrome)
      if (update.asks.every(item => asks.includes(item))) move(profile, id, '.new', '.next')
      else discard(profile, id)
    } catch { discard(profile, id) }
  }
}
