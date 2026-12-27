import { isExtension } from './extensions.mjs'

const clean = text => text.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')

/** Accepts what a person types as an address. Only web pages: no file:, javascript: or chrome: */
export function toUrl(typed) {
  const text = typed.trim()
  if (text === 'about:blank') return text
  const local = /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(text)
  const full = /^https?:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`
  if (/\s/.test(text) || (!/^https?:\/\//i.test(text) && /^[a-z][\w+.-]*:(?!\d)/i.test(text))) return
  try { return new URL(full).href } catch { }
}

/** What to show as the site: the host in ASCII, so a look-alike name can't pass, and a warning when not encrypted. */
export function siteOf(url) {
  try {
    const { protocol, host, hostname } = new URL(url)
    if (protocol === 'https:') return { host, secure: true }
    if (protocol === 'http:') return { host, secure: ['localhost', '127.0.0.1', '[::1]'].includes(hostname) }
    if (isExtension(url)) return { host: 'Extension', secure: true }
  } catch { }
  return { host: clean(url || 'about:blank').slice(0, 60), secure: true }
}

const BUTTONS = [['back', ' ‹ Back '], ['reload', ' Reload ']]

/** One line, and the columns where each button is. */
export function renderBar({ cols, url, editing, dialog, message, stats, extensions = [] }) {
  const zones = []
  let text = '', used = 0
  const add = (label, style = '', action) => {
    const chars = [...label].slice(0, cols - used)
    if (action) zones.push({ action, from: used, to: used + chars.length })
    text += `\x1b[0;7${style}m${chars.join('')}`
    used += chars.length
  }

  if (dialog) {
    add(' OK ', ';1', 'accept')
    add('│')
    if (dialog.type !== 'alert') { add(' Cancel ', ';1', 'dismiss'); add('│') }
    add(` ${clean(dialog.message)}`)
  } else {
    const added = extensions.filter(({ url }) => url).map(({ url, name }) => [url, ` ${clean(name).split(' ')[0].slice(0, 12)} `])
    for (const [action, label] of [...BUTTONS, ...added]) { add(label, '', action); add('│') }
    if (editing !== undefined) {
      const room = Math.max(1, cols - used - 7)
      add(' Go to ', ';2')
      add([...clean(editing)].slice(-room + 1).join('') + '▏')
    } else {
      const from = used
      const { host, secure } = siteOf(url)
      if (!secure) add(' Not secure ', ';31;1')
      // The end of the name says who owns it, so that is the part to keep.
      const room = Math.max(8, cols - used - 2)
      const chars = [...host]
      add(` ${chars.length > room ? '…' + chars.slice(1 - room).join('') : host} `, ';1')
      if (message) add(` ${clean(message)}`)
      if (stats && used + stats.length < cols) { add(' '.repeat(cols - used - stats.length)); add(stats) }
      zones.push({ action: 'edit', from, to: cols })
    }
  }
  add(' '.repeat(cols - used))
  return { text: `\x1b7\x1b[1;1H${text}\x1b[0m\x1b8`, zones }
}
