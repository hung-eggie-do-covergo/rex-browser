#!/usr/bin/env node
// Opens the local sign-in page, with the measurements on.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { run } from '../lib/app.mjs'
import { serve } from './server.mjs'

const server = await serve()
await run({
  url: `http://127.0.0.1:${server.address().port}/`,
  stats: true,
  profile: process.argv[2] ?? join(homedir(), 'Library/Application Support/rex-browser/test-profile'),
})
