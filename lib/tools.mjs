// The pages of the other tools, as tabs. They run on the person's device, with sound and a microphone, so they are not pictures from
// Chrome: this passes them on, as Rex brings only one port to the device.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { request as ask } from 'node:http'
import { promisify } from 'node:util'

// What a page may ask of its own server. The other addresses there are for agents.
const RECORDER = { GET: /^$|^events$|^take\/[\w-]+\/[\w-]+\.wav$/, PUT: /^take$/, POST: /^(busy|choose|accept|words|finish)$/ }
const TOOLS = {
  'rex-recorder': { place: () => '', page: id => `?r=${id}&tab`, may: (method, rest) => RECORDER[method]?.test(rest) },
  'rex-dailies': {
    place: id => `r/${id}/`, page: () => '?tab',
    may: (method, rest) => rest.startsWith('recorder/') ? RECORDER[method]?.test(rest.slice(9))
      : { GET: /^$|^(info|state|video|levels)$|^still\/[\w-]+\.jpg$|^notes\/\w+\/(take|place)$/, PUT: /^notes\/\w+$/, POST: /^notes\/\w+\/take$|^done$/ }[method]?.test(rest),
  },
}
const SENT = ['accept', 'content-length', 'content-type', 'range', 'x-mic', 'x-sha256'], ANSWERED = ['accept-ranges', 'content-length', 'content-range', 'content-type']
const some = (headers, names) => Object.fromEntries(names.filter(name => headers[name] !== undefined).map(name => [name, headers[name]]))

/** These pages share an address with the one that controls the browser, so only the scripts they were made with may run in them. */
export const policy = html => {
  const own = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`)
  return `default-src 'none'; script-src ${[...own, 'blob:'].join(' ')}; worker-src blob:; style-src 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; font-src data:; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`
}

const links = new Map()
const linkOf = async app => {
  if (!links.has(app)) {
    const { stdout } = await promisify(execFile)(app, ['link'], { timeout: 15_000 }), link = new URL(stdout.trim())
    if (link.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(link.hostname)) throw new Error('Not on this Mac')
    links.set(app, link)
  }
  return links.get(app)
}

export const addressOf = ({ app, id }) => `tab/${app}/${id}/${TOOLS[app].page(id)}`

/** Ends a recording whose page is gone, with what has arrived. */
export const finish = async id => {
  const link = await linkOf('rex-recorder')
  await fetch(new URL('finish', link), { method: 'POST', headers: { origin: link.origin, 'content-type': 'application/json' }, body: JSON.stringify({ request: id }) })
}

/** Passes one request on. `path` is what follows our own secret, and `known` says whether there is such a tab. */
export async function passOn(path, known, request, response) {
  const [, app, id, rest] = /^\/tab\/([\w-]+)\/([\w-]+)\/([^?]*)/.exec(path) ?? [], { method, headers } = request
  const from = method === 'GET' || headers.origin === `http://${headers.host}`
  if (!Object.hasOwn(TOOLS, app ?? '') || !known(app, id) || !from || !TOOLS[app].may(method, rest)) return response.writeHead(404).end()
  const away = () => {
    links.delete(app)
    if (response.headersSent) return response.destroy()
    response.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: `${app} doesn't answer` }))
  }
  const pass = async again => {
    const link = await linkOf(app), query = path.includes('?') ? path.slice(path.indexOf('?')) : ''
    const call = ask({ host: '127.0.0.1', port: link.port, method, path: `${link.pathname}${TOOLS[app].place(id)}${rest}${query}`, headers: { host: link.host, ...some(headers, SENT) } }, async answer => {
      const kept = { ...some(answer.headers, ANSWERED), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
      answer.on('error', away)
      if (!/^text\/html/.test(kept['content-type'])) return answer.pipe(response.writeHead(answer.statusCode, kept))
      const html = Buffer.concat(await answer.toArray()).toString()
      response.writeHead(answer.statusCode, { ...kept, 'content-security-policy': policy(html) }).end(html)
    })
    response.on('close', () => call.destroy())
    // It may have started again on another port.
    call.on('error', () => { if (again || method !== 'GET' || response.headersSent || response.destroyed) return away(); links.delete(app); pass(true).catch(away) })
    request.pipe(call)
  }
  await pass().catch(away)
}
