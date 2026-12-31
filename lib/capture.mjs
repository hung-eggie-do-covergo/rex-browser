import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const LONGEST = 300
const CELL = 400
export const newFolder = () => mkdtempSync(join(tmpdir(), 'rex-browser-'))
/** What a picture costs a model, by Anthropic's rule of thumb. */
export const tokens = (width, height) => Math.round(width * height / 750)
const clock = seconds => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`

const ffmpeg = args => promisify(execFile)('ffmpeg', ['-v', 'error', '-y', ...args]).catch(error => {
  throw new Error(error.code === 'ENOENT' ? 'Recordings need ffmpeg: brew install ffmpeg' : `ffmpeg failed: ${error.stderr?.trim().split('\n').at(-1)}`)
})

/** Records one tab over a connection of its own, so it doesn't change what a person sees. */
export async function record(ask, listeners, entry, onEnd) {
  await ffmpeg(['-version'])
  const { sessionId } = await ask('Target.attachToTarget', { targetId: entry.id, flatten: true })
  const send = (method, params) => ask(method, params, { sessionId }).catch(() => {})
  const folder = newFolder(), frames = [], steps = []
  let running = 0, since, ended = false
  const now = () => running + (since === undefined ? 0 : (performance.now() - since) / 1000)
  const resume = () => {
    if (ended || since !== undefined) return
    since = performance.now()
    return send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1280, maxHeight: 1280 })
  }
  const pause = () => {
    if (since === undefined) return
    running = now()
    since = undefined
    return send('Page.stopScreencast')
  }
  listeners.set(sessionId, (method, params) => {
    if (method !== 'Page.screencastFrame') return
    // Answering late holds it to about 15 pictures a second.
    setTimeout(() => send('Page.screencastFrameAck', { sessionId: params.sessionId }), 60)
    if (since === undefined || !/^(https?:|about:blank)/.test(entry.url)) return
    const file = join(folder, `${frames.length}.jpg`)
    writeFileSync(file, Buffer.from(params.data, 'base64'), { mode: 0o600 })
    frames.push({ at: now(), file, width: params.metadata.deviceWidth, height: params.metadata.deviceHeight })
  })
  const stop = async () => {
    if (ended) return
    await pause()
    ended = true
    clearTimeout(limit)
    listeners.delete(sessionId)
    await ask('Target.detachFromTarget', { sessionId }).catch(() => {})
    onEnd()
  }
  const limit = setTimeout(stop, LONGEST * 1000)
  await send('Page.enable')
  await resume()

  /** Chrome only sends a picture when something changes, so each is held until the next one. */
  const list = () => {
    const file = join(folder, 'list.txt'), name = frame => frame.file.split('/').at(-1)
    // The last one is named twice, or ffmpeg ignores how long it stays.
    writeFileSync(file, ['ffconcat version 1.0', ...frames.flatMap((frame, i) => [`file ${name(frame)}`, `duration ${Math.max(.01, (frames[i + 1]?.at ?? now()) - frame.at).toFixed(3)}`]), `file ${name(frames.at(-1))}`].join('\n'))
    return ['-f', 'concat', '-i', file]
  }
  const fit = (width, height) => `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:-1:-1:color=white,setsar=1`
  const last = moment => frames.findLast(({ at }) => at <= moment + .05) ?? frames[0]
  const shape = () => {
    if (!frames.length) throw new Error('Nothing was recorded')
    return frames[0].height / frames[0].width
  }
  return {
    folder, steps, stop, pause, resume,
    get ended() { return ended },
    /** Notes what an agent does. The words must never hold what it typed. */
    step(text) { const step = { at: now(), text }; steps.push(step); return { done: () => { step.end = now() }, at: (words, x, y) => Object.assign(step, { text: words, x, y, clicked: now() }) } },
    async video(path) {
      const width = 1280, height = Math.round(width * shape() / 2) * 2
      const marks = steps.filter(({ x }) => x !== undefined).map(({ clicked, x, y }) => {
        // The page can change size halfway, and is then fitted into the first one's shape.
        const page = last(clicked), scale = Math.min(width / page.width, height / page.height)
        const left = Math.round((width - page.width * scale) / 2 + x * scale - 14), top = Math.round((height - page.height * scale) / 2 + y * scale - 14)
        return `drawbox=x=${left}:y=${top}:w=28:h=28:color=0xf16596:t=3:enable='between(t,${(clicked - .4).toFixed(2)},${(clicked + .1).toFixed(2)})'`
      })
      await ffmpeg([...list(),
        '-vf', [fit(width, height), 'fps=15', ...marks, 'format=yuv420p'].join(), '-t', now().toFixed(2), '-c:v', 'libx264', '-crf', '26', '-preset', 'veryfast', '-movflags', '+faststart', path])
      return { path, line: `${path}  video for people, ${clock(now())} long, ${Math.ceil(statSync(path).size / 1024)} KB` }
    },
    /** One small picture that shows the page after each step, with the steps as text. */
    async sheet(path, most = 6) {
      const moments = [{ at: 0, text: 'Start' }, ...steps.map(step => ({ at: step.end ?? step.at, text: step.text }))]
      if (moments.length < 3) for (let i = 1; i < most; i++) moments.push({ at: now() * i / (most - 1), text: '' })
      moments.sort((a, b) => a.at - b.at)
      // The latest step for each picture: two steps that look the same don't need two.
      const seen = [...new Map(moments.map(moment => [last(moment.at), moment]))]
      const chosen = seen.length <= most ? seen : Array.from({ length: most }, (_, i) => seen[Math.round(i * (seen.length - 1) / Math.max(1, most - 1))])
      // An even height, as ffmpeg can't pad these pictures to an odd one.
      const across = chosen.length < 2 ? 1 : chosen.length < 5 ? 2 : 3, down = Math.ceil(chosen.length / across), height = Math.round(CELL * shape() / 2) * 2
      await ffmpeg([...chosen.flatMap(([frame]) => ['-i', frame.file]), '-filter_complex',
        `${chosen.map((_, i) => `[${i}]${fit(CELL, height)}[p${i}];`).join('')}${chosen.map((_, i) => `[p${i}]`).join('')}concat=n=${chosen.length},tile=${across}x${down}:nb_frames=${chosen.length}:padding=6:color=gray`, '-frames:v', '1', '-update', '1', path])
      const shown = new Map(chosen.map(([, moment], i) => [moment, i + 1]))
      return [`${path}  ${chosen.length} moments, row by row, about ${tokens(across * CELL + 6 * (across - 1), down * height + 6 * (down - 1))} tokens`,
        ...moments.filter(moment => moment.text || shown.has(moment)).map(moment => `  ${clock(moment.at)}  ${moment.text}${shown.has(moment) ? `  [picture ${shown.get(moment)}]` : ''}`)].join('\n')
    },
    async still(path, seconds) {
      const frame = frames.findLast(({ at }) => at <= seconds) ?? frames[0], width = 800, height = Math.round(width * shape() / 2) * 2
      await ffmpeg(['-i', frame.file, '-vf', fit(width, height), path])
      return `${path}  ${width}x${height}, about ${tokens(width, height)} tokens`
    },
    forget() { rmSync(folder, { recursive: true, force: true }) },
  }
}
