// Chrome on a Mac takes editing keys as commands, not only as key presses.
const KEYS = {
  Enter: [13, 'insertNewline', '\r'], Tab: [9], Escape: [27], Backspace: [8, 'deleteBackward'], Delete: [46, 'deleteForward'],
  ArrowLeft: [37, 'moveLeft'], ArrowUp: [38, 'moveUp'], ArrowRight: [39, 'moveRight'], ArrowDown: [40, 'moveDown'],
  Home: [36, 'moveToBeginningOfLine'], End: [35, 'moveToEndOfLine'], PageUp: [33], PageDown: [34],
}
const CONTROL = { a: 'selectAll', u: 'deleteToBeginningOfLine', w: 'deleteWordBackward', k: 'deleteToEndOfParagraph' }
const ALT = 1, SHIFT = 8

export function keyEvents({ key, modifiers }) {
  if (!KEYS[key]) {
    if (!CONTROL[key]) return []
    const event = { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers }
    return pair({ ...event, commands: [CONTROL[key]] })
  }
  let [code, command, text] = KEYS[key]
  if (key === 'Backspace' && modifiers & ALT) command = 'deleteWordBackward'
  if (key.startsWith('Arrow') && modifiers & SHIFT) command += 'AndModifySelection'
  return pair({ key, code: key, windowsVirtualKeyCode: code, modifiers, text, commands: command ? [command] : [] })
}

const pair = down => [
  ['Input.dispatchKeyEvent', { type: down.text ? 'keyDown' : 'rawKeyDown', ...down }],
  ['Input.dispatchKeyEvent', { ...down, type: 'keyUp', text: undefined, commands: undefined }],
]

/** Key presses for plain characters, since sign-in pages often listen for them, and an insert for the rest. */
export function textEvents(text) {
  return [...text].flatMap(char => {
    if (!/^[ -~]$/.test(char)) return [['Input.insertText', { text: char }]]
    const upper = char.toUpperCase()
    const code = /[A-Z]/.test(upper) ? `Key${upper}` : /\d/.test(char) ? `Digit${char}` : char === ' ' ? 'Space' : ''
    return pair({ key: char, code, windowsVirtualKeyCode: /[A-Z\d ]/.test(upper) ? upper.charCodeAt(0) : 0, text: char })
  })
}
