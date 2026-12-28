import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = join(import.meta.dirname, '..'), read = path => readFileSync(join(root, path), 'utf8')

test('the reference has every command and option', () => {
  const doc = read('docs/reference.md')
  const [, methods] = /^  const commands = \{\n(.+?)^  \}$/ms.exec(read('lib/agents.mjs'))
  const commands = [...methods.matchAll(/^    async (\w+)/gm)].map(([, name]) => name)
  // The last ones are handled elsewhere, as they don't need the agent to have its tab.
  for (const name of [...commands, 'close', 'ask', 'show', 'quit', 'check']) assert.match(doc, new RegExp(`^\\|.*\`${name}\\b`, 'm'), name)
  for (const command of ['rex-browser-do', 'rex-browser-web', 'rex-browser']) {
    for (const [option] of /const usage = `[^`]+/.exec(read(command))[0].matchAll(/--\w+/g)) assert.ok(doc.includes(option), `${command} ${option}`)
  }
})

test('links between the documents work', () => {
  const headings = path => [...read(path).matchAll(/^#+ (.+)$/gm)].map(([, text]) => text.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'))
  for (const path of ['README.md', ...readdirSync(join(root, 'docs')).filter(name => name.endsWith('.md')).map(name => `docs/${name}`)]) {
    for (const [, file, heading] of read(path).matchAll(/\]\((?!https?:)([^)#]*)#?([^)]*)\)/g)) {
      const target = file ? join(path, '..', file) : path
      assert.ok(existsSync(join(root, target)), `${path}: ${target}`)
      if (heading) assert.ok(headings(target).includes(heading), `${path}: ${target}#${heading}`)
    }
  }
})
