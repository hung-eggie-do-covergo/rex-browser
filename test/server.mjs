import http from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const page = body => `<!doctype html><meta charset="utf-8"><body style="font:20px system-ui;padding:40px">${body}`
const pages = {
  '/': readFileSync(new URL('login.html', import.meta.url)),
  '/welcome': page('<h1>Signed in</h1><p id="result">Welcome, test</p>'),
  '/popup': page(`<h1>Popup sign-in</h1><button style="font:inherit;padding:16px" onclick="opener.postMessage('Signed in by popup','*');window.close()">Allow</button>`),
}

export function serve(port = 0) {
  const server = http.createServer((req, res) => {
    const body = pages[req.url]
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }).end(body ?? 'Not found')
  })
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server)))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(Number(process.argv[2] ?? 8765))
  console.log(`http://localhost:${server.address().port}/`)
}
