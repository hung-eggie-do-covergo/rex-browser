import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const NAME = 'Rex Browser'
// Written once, so Chrome never saves a password or form value typed here.
const PREFERENCES = {
  credentials_enable_service: false,
  profile: { password_manager_enabled: false },
  autofill: { profile_enabled: false, credit_card_enabled: false },
}

/** Chrome shows this name in its profile menu and window list. It can only be set while Chrome is closed. */
function nameProfile(profile) {
  const edit = (file, change) => {
    const path = join(profile, file), data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
    change(data)
    writeFileSync(path, JSON.stringify(data))
  }
  edit('Default/Preferences', data => { data.profile = { ...data.profile, name: NAME } })
  edit('Local State', data => {
    const cache = (data.profile ??= {}).info_cache ??= {}
    cache.Default = { ...cache.Default, name: NAME, is_using_default_name: false }
  })
}

/** The process ID of a Chrome that has this profile open, if any. Starting a second one would open a tab in the first. */
export function openIn(profile) {
  try {
    const pid = Number(readlinkSync(join(profile, 'SingletonLock')).split('-').at(-1))
    process.kill(pid, 0)
    return pid
  } catch { }
}

export class Chrome {
  #child
  #nextId = 0
  #pending = new Map()
  onEvent = () => {}
  onExit = () => {}

  constructor(profile, { port = false } = {}) {
    if (!existsSync(join(profile, 'Default', 'Preferences'))) {
      mkdirSync(join(profile, 'Default'), { recursive: true, mode: 0o700 })
      writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify(PREFERENCES), { mode: 0o600 })
    }
    nameProfile(profile)
    // The pipe is ours, and Chrome quits when it closes, even if we are killed.
    // The port lets any program here control Chrome. Chrome binds it to loopback and writes it to DevToolsActivePort.
    // Screencast frames follow this scale, not the emulated one.
    this.#child = spawn(CHROME, [
      '--force-device-scale-factor=2', '--remote-debugging-pipe', ...port ? ['--remote-debugging-port=0'] : [], `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-breakpad', '--hide-crash-restore-bubble',
      // The app is hidden, and pages must keep drawing there.
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
      // Lets the pipe, and only the pipe, load an extension from a folder.
      '--enable-unsafe-extension-debugging',
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
    this.exited = new Promise(resolve => {
      this.#child.once('error', resolve)
      this.#child.once('exit', resolve)
    }).then(() => {
      for (const { reject } of this.#pending.values()) reject(new Error('Chrome closed'))
      this.#pending.clear()
      this.onExit()
    })
    this.#child.stdio[3].on('error', () => {})
    this.#read(this.#child.stdio[4])
  }

  #read(pipe) {
    let parts = []
    pipe.on('error', () => {})
    pipe.on('data', data => {
      let end
      while ((end = data.indexOf(0)) >= 0) {
        parts.push(data.subarray(0, end))
        this.#receive(JSON.parse(Buffer.concat(parts).toString()))
        parts = []
        data = data.subarray(end + 1)
      }
      if (data.length) parts.push(data)
    })
  }

  #receive(message) {
    if (!message.id) return this.onEvent(message.method, message.params, message.sessionId)
    const call = this.#pending.get(message.id)
    this.#pending.delete(message.id)
    if (message.error) call?.reject(new Error(message.error.message))
    else call?.resolve(message.result)
  }

  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.#nextId
      this.#pending.set(id, { resolve, reject })
      this.#child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    })
  }

  /** Hides the app on the host, like Cmd+H. Moved or minimized windows crop the picture or break Bitwarden's popups. */
  hide() {
    // Chrome brings itself forward a moment after it opens a window, so once is not enough.
    const script = `ObjC.import('AppKit')
      const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${this.#child.pid})
      for (let i = 0; i < 20; i++) { if (!app.hidden) app.hide; delay(0.1) }`
    spawn('osascript', ['-l', 'JavaScript', '-e', script], { stdio: 'ignore' }).on('error', () => {})
  }

  async close() {
    this.send('Browser.close').catch(() => {})
    const force = setTimeout(() => this.#child.kill('SIGKILL'), 3000)
    await this.exited
    clearTimeout(force)
  }
}
