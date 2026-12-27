// Builds dist/rex-browser: Node and all of this in one file. The other two commands are links to it.
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const commands = ['rex-browser', 'rex-browser-do', 'rex-browser-web']
process.chdir(import.meta.dirname)
rmSync('dist', { recursive: true, force: true })
mkdirSync('dist')

// Inside the file Node only takes a name that ends in .mjs for a module.
const assets = Object.fromEntries([...commands.map(name => [`${name}.mjs`, name]), ...['docs/logo.svg', ...readdirSync('lib').map(name => `lib/${name}`)].map(path => [path, path])])
writeFileSync('dist/main.mjs', "import { basename } from 'node:path'\nawait import(`./${basename(process.argv0)}.mjs`)\n")
writeFileSync('dist/sea.json', JSON.stringify({ main: 'dist/main.mjs', mainFormat: 'module', output: 'dist/rex-browser', useVfs: true, assets, disableExperimentalSEAWarning: true }))
execFileSync(process.execPath, ['--build-sea', 'dist/sea.json'], { stdio: 'inherit' })
execFileSync('codesign', ['--sign', '-', '--force', 'dist/rex-browser'], { stdio: 'inherit' })
rmSync('dist/main.mjs')
rmSync('dist/sea.json')

for (const name of commands.slice(1)) symlinkSync('rex-browser', join('dist', name))
cpSync('skill', 'dist/skill', { recursive: true })
copyFileSync('LICENSE', 'dist/LICENSE')
copyFileSync(join(process.execPath, '../../LICENSE'), 'dist/LICENSE-node')
