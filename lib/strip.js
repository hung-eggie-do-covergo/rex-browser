// In both pages: the one with the browser, and the script on a second device.
let strip
/** rex-recorder's strip, which keeps the voice of who presents. It hears which line is on, and only a tap in it starts it. */
const showStrip = live => {
  if (strip?.id !== live?.id) {
    strip?.frame.remove()
    strip = live && { id: live.id, frame: Object.assign(document.createElement('iframe'), { className: 'live', title: 'Your voice', allow: 'microphone', src: `${location.pathname}/tab/rex-recorder/${live.id}/?r=${live.id}&tab&live` }) }
    if (strip) main.after(strip.frame)
  }
  if (!strip) return
  strip.live = live
  if (!strip.ready) return
  const { line, paused, end } = live, tell = message => strip.frame.contentWindow.postMessage({ app: 'rex-browser', ...message }, location.origin)
  if (end) { if (!strip.ended) { strip.ended = true; tell({ type: 'end' }) } return }
  if (strip.line !== line) { strip.line = line; tell({ type: 'line', line }) }
  if (strip.paused !== paused) { strip.paused = paused; tell({ type: 'pause', on: paused }) }
}
addEventListener('message', ({ origin, source, data }) => {
  if (origin !== location.origin || !strip || source !== strip.frame.contentWindow || data?.app !== 'rex-recorder' || data.request !== strip.id) return
  // After a reload it knows nothing any more.
  if (data.type === 'ready') { Object.assign(strip, { ready: true, line: undefined, paused: false, ended: false }); showStrip(strip.live) }
  if (data.type === 'done') strip.frame.hidden = true
})
/** One button for both: shows a line that was just written, else goes on. The field offers the line that is there, to change it. */
const writes = (field, button, now, tellLine, tellNext, isOver) => {
  const isNew = () => !!field.value.trim() && field.value.trim() !== now()
  const press = () => { if (!isNew()) return tellNext(); tellLine(field.value.trim()); field.value = ''; field.blur(); name() }
  const name = () => { button.textContent = isNew() ? 'Use line' : isOver() ? 'Make the film' : 'Next' }
  field.oninput = name
  field.onfocus = () => { if (!field.value) field.value = now() }
  field.onblur = () => { if (!isNew()) field.value = ''; name() }
  field.onkeydown = event => { event.stopPropagation(); if (event.key === 'Enter' && !event.isComposing && isNew()) press() }
  button.onclick = press
  return Object.assign(isNew, { label: name })
}
/** What the page says while no step waits. */
const idleWords = pausing => !pausing ? 'The agent works on its next step' : pausing.steps ? 'Nothing more is waiting. Add a last line, or finish here' : 'The agent has not begun a step yet'
