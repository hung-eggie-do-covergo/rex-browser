// Runs inside the page, in a world of its own that the page's scripts can't see or change.
const PAGE = () => {
  const ACTS = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable=""],[contenteditable=true],' +
    ['button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'switch', 'combobox', 'textbox'].map(role => `[role=${role}]`).join()
  const LOOSE = '[onclick],[tabindex]:not([tabindex="-1"])'
  const DIALOG = 'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]'
  const tidy = (text, most = 100) => { const line = (text ?? '').replace(/\s+/g, ' ').trim(); return line.length > most ? line.slice(0, most) + '…' : line }
  const labelOf = e => {
    const label = e.labels?.[0]?.cloneNode(true)
    label?.querySelectorAll('select,textarea,datalist,script,style').forEach(inside => inside.remove())
    return label?.textContent.trim()
  }
  const isHidden = e => /^(script|style|noscript|template|svg|head)$/.test(e.localName) || e.checkVisibility?.({ visibilityProperty: true }) === false && getComputedStyle(e).display !== 'contents'
  const insideOf = e => e.localName === 'slot' && e.assignedNodes().length ? e.assignedNodes() : (e.shadowRoot ?? e).childNodes
  /** The text in it as it is drawn. innerText leaves out what sits in slots and shadow roots. */
  const drawnIn = node => node.nodeType === 3 ? node.data : node.nodeType !== 1 || isHidden(node) ? '' : [...insideOf(node)].map(drawnIn).join(' ')
  const textOf = e => e.innerText || drawnIn(e).trim()
  const nameOf = e => tidy(e.getAttribute('aria-label')
    || e.getAttribute('aria-labelledby')?.split(/\s+/).map(id => e.getRootNode().getElementById?.(id)?.innerText ?? '').join(' ').trim()
    || labelOf(e) || (e.matches('input,textarea,select') ? '' : textOf(e))
    || e.getAttribute('placeholder') || e.title || e.querySelector('img[alt]')?.alt || (/^(submit|button|reset)$/.test(e.type) ? e.value : '') || e.name || '')
  const kindOf = e => {
    const role = e.getAttribute('role'), tag = e.localName
    if (role) return role
    if (tag === 'a') return 'link'
    if (tag === 'input') return ['submit', 'button', 'reset', 'image'].includes(e.type) ? 'button' : ['checkbox', 'radio', 'file'].includes(e.type) ? e.type : `${e.type} field`
    return tag === 'textarea' || e.isContentEditable ? 'text field' : tag
  }
  /** What a dropdown that isn't a select has chosen, when its name is only its label. */
  const chosenIn = e => {
    const text = e.matches('[role=combobox],[aria-haspopup=listbox]') && !e.matches('input,textarea,select') ? tidy(textOf(e)) : ''
    return text && text !== nameOf(e) ? `= "${text}"` : ''
  }
  // A password's value never leaves the page, only whether there is one.
  const stateOf = e => [
    e.type === 'password' ? (e.value ? 'filled' : 'empty') : e.matches('select') ? `= "${tidy(e.selectedOptions[0]?.text)}" of ${[...e.options].slice(0, 12).map(o => `"${tidy(o.text, 40)}"`).join(', ')}`
      : e.matches('textarea,input') && !/^(submit|button|reset|checkbox|radio|file|image)$/.test(e.type) && e.value ? `= "${tidy(e.value)}"` : chosenIn(e),
    e.checked || e.getAttribute('aria-checked') === 'true' ? 'checked' : '', e.disabled || e.getAttribute('aria-disabled') === 'true' ? 'disabled' : '',
    e.getAttribute('aria-expanded') === 'true' ? 'open' : '', e.matches('[aria-selected=true], [aria-pressed=true]') ? 'selected' : '',
  ].filter(Boolean).join(', ')

  const holds = (outer, e) => { while ((e = e.assignedSlot ?? e.parentNode ?? e.host)) if (e === outer) return true; return false }
  /** Whether what a person sees in the middle of it is really part of it, and not something that covers it. */
  const inFront = e => {
    const box = e.getBoundingClientRect(), page = e.ownerDocument, { innerWidth: width, innerHeight: height } = page.defaultView
    const left = Math.max(0, box.left), right = Math.min(width, box.right), top = Math.max(0, box.top), bottom = Math.min(height, box.bottom)
    const x = (left + right) / 2, y = (top + bottom) / 2
    let hit = page.elementFromPoint(x, y)
    for (let inside; (inside = hit?.shadowRoot?.elementFromPoint(x, y)) && inside !== hit;) hit = inside
    return !!hit && (hit === e || holds(e, hit))
  }

  globalThis.look = () => {
    const found = globalThis.found = [], lines = [], front = []
    let text = '', lead = ''
    const flush = () => { const line = tidy(text, 600); if (line) lines.push(lead + line); text = ''; lead = '' }
    // A dialog often comes last in the page, after everything it covers.
    const visit = node => {
      if (node.nodeType !== 1 || !node.matches(DIALOG) || !inFront(node)) return walk(node)
      flush()
      const start = lines.length
      walk(node)
      flush()
      front.push(...lines.splice(start))
    }
    const walk = node => {
      if (node.nodeType === 3) { text += node.data; return }
      if (node.nodeType !== 1 || isHidden(node)) return
      const acts = node.matches(ACTS)
      if (acts || node.matches(LOOSE)) {
        flush()
        const state = stateOf(node)
        lines.push(`[${found.push(node)}] ${kindOf(node)} "${nameOf(node)}"${state ? ` ${state}` : ''}`)
        if (acts) return
      }
      if (node.localName === 'iframe') {
        flush()
        let inside
        try { inside = node.contentDocument?.body } catch { }
        if (inside) visit(inside)
        else lines.push(`(a frame from another site: ${tidy(node.title) || 'no name'}. Use shot, then click X Y)`)
        return flush()
      }
      const block = node.localName === 'br' || !/^(inline|contents)/.test(getComputedStyle(node).display)
      if (block) flush()
      if (/^h[1-6]$/.test(node.localName)) lead = '#'.repeat(+node.localName[1]) + ' '
      for (const child of insideOf(node)) visit(child)
      if (block) flush(); else text += ' '
    }
    visit(document.body)
    flush()
    return { lines: front.length ? ['(In front of the page:)', ...front, '(The page behind it:)', ...lines] : lines, top: Math.round(scrollY), height: innerHeight, total: document.documentElement.scrollHeight }
  }

  /** The number of the one thing with this name, as the page is now. Numbers from the last look stay as they were. */
  globalThis.named = wanted => {
    const before = globalThis.found ?? [], name = tidy(wanted).toLowerCase()
    globalThis.look()
    const seen = globalThis.found, numberOf = e => before.indexOf(e) + 1 || before.push(e)
    globalThis.found = before
    const all = seen.filter(e => nameOf(e).toLowerCase() === name)
    // A box around a button often has the same name.
    const same = all.filter(e => !all.some(other => holds(e, other)))
    if (same.length === 1) return numberOf(same[0])
    const near = same.length ? same : seen.filter(e => nameOf(e).toLowerCase().includes(name)), few = near.slice(0, 8)
    const list = few.map(e => `\n[${numberOf(e)}] ${kindOf(e)} "${nameOf(e)}"`).join('') + (near.length > few.length ? `\nand ${near.length - few.length} more` : '')
    return { error: `${same.length || 'Nothing'} here ${same.length ? 'have' : 'has'} the name "${tidy(wanted)}".${list ? ` Use a number:${list}` : ' Look again.'}` }
  }

  /** All of what is in a field, line breaks included. look shows only its beginning. */
  globalThis.valueIn = number => {
    const element = globalThis.found?.[number - 1]
    if (!element?.isConnected) return { error: `There is no [${number}] any more. Look again.` }
    if (element.type === 'password') return { error: `[${number}] is a password, and those stay in the page.` }
    return element.matches('select') ? element.selectedOptions[0]?.text ?? '' : element.matches('input,textarea') ? element.value : textOf(element)
  }

  globalThis.aim = number => {
    const element = globalThis.found?.[number - 1]
    if (!element?.isConnected) return { error: `There is no [${number}] any more. Look again.` }
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    const box = [...element.getClientRects()].find(({ width, height }) => width && height)
    if (!box) return { error: `[${number}] can't be seen now. Look again.` }
    let x = box.x + box.width / 2, y = box.y + box.height / 2
    const hit = element.getRootNode().elementFromPoint?.(x, y)
    if (hit && hit !== element && !holds(element, hit) && !holds(hit, element) && ![...element.labels ?? []].some(label => label.contains(hit))) {
      return { error: `[${number}] is behind something else: ${hit.localName} "${tidy(hit.innerText, 60)}"` }
    }
    for (let view = element.ownerDocument.defaultView; view.frameElement; view = view.parent) {
      const frame = view.frameElement.getBoundingClientRect()
      x += frame.x + view.frameElement.clientLeft; y += frame.y + view.frameElement.clientTop
    }
    return { x, y, width: box.width, height: box.height, name: nameOf(element), select: element.localName === 'select' }
  }

  globalThis.frameOf = number => {
    const { error, x, y } = globalThis.aim(number)
    // What covers it doesn't matter for a picture.
    const element = globalThis.found?.[number - 1], box = element?.isConnected && element.getBoundingClientRect()
    if (!box?.width) return { error: error ?? `[${number}] can't be seen now. Look again.` }
    const inside = x === undefined ? { x: box.x, y: box.y } : { x: x - box.width / 2, y: y - box.height / 2 }
    const left = Math.max(0, inside.x - 8), top = Math.max(0, inside.y - 8)
    return { x: left, y: top, width: Math.min(innerWidth - left, box.width + 16), height: Math.min(innerHeight - top, box.height + 16) }
  }

  /** What is at a place, for a person who points at it. Once picked it gets a number, so the agent can use it. */
  globalThis.pointAt = (x, y, picked) => {
    let element = document.elementFromPoint(x, y)
    for (let inside; (inside = element?.shadowRoot?.elementFromPoint(x, y)) && inside !== element;) element = inside
    if (!element) return { error: 'There is nothing there.' }
    element = element.closest(ACTS) ?? element
    const { x: left, y: top, width, height } = element.getBoundingClientRect(), box = { x: left, y: top, width, height }
    if (!picked) return box
    const found = globalThis.found ??= [], number = found.indexOf(element) + 1 || found.push(element)
    return { ...box, text: `[${number}] ${kindOf(element)} "${nameOf(element)}"` }
  }

  /** Fills a field in one go and gives the focus back, for when a person uses the same page. */
  globalThis.fill = (number, text, stay) => {
    const element = globalThis.found[number - 1], page = element.ownerDocument, before = element.getRootNode().activeElement
    element.focus({ preventScroll: true })
    if (element.isContentEditable) page.getSelection().selectAllChildren(element); else element.select?.()
    page.execCommand(text ? 'insertText' : 'delete', false, text)
    // Fields such as a date only take a whole value.
    if ('value' in element && !element.value === !!text) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, text)
      for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true }))
    }
    if (!stay) before?.focus({ preventScroll: true })
  }

  /** Whether a picture of this page could give away a password or a code. */
  globalThis.secret = () => [...document.querySelectorAll('input[type=password],input[autocomplete*=password],input[autocomplete=one-time-code]')].some(({ value }) => value)

  /** What is inside a box that a person dragged: its text, and things to use with their numbers. */
  globalThis.within = box => {
    const inside = ({ x, y, width, height }) => {
      const across = x + width / 2, down = y + height / 2
      return width && height && across >= box.x && across <= box.x + box.width && down >= box.y && down <= box.y + box.height
    }
    const lines = [], found = globalThis.found ??= [], range = document.createRange()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let node; lines.length < 40 && (node = walker.nextNode());) {
      if (node.nodeType === 3) {
        if (!node.data.trim() || node.parentElement.closest(`script,style,noscript,label,${ACTS}`)) continue
        range.selectNodeContents(node)
        if ([...range.getClientRects()].some(inside) && node.parentElement.checkVisibility({ visibilityProperty: true })) lines.push(tidy(node.data, 200))
      } else if (node.matches(`${ACTS},${LOOSE}`) && node.checkVisibility({ visibilityProperty: true }) && inside(node.getBoundingClientRect())) {
        const state = stateOf(node)
        lines.push(`[${found.indexOf(node) + 1 || found.push(node)}] ${kindOf(node)} "${nameOf(node)}"${state ? ` ${state}` : ''}`)
      }
    }
    return lines
  }

  globalThis.choose = (number, wanted) => {
    const element = globalThis.found[number - 1]
    const option = [...element.options].find(({ text, value }) => tidy(text) === wanted || value === wanted)
    if (!option) return { error: `[${number}] has no "${wanted}"` }
    element.value = option.value
    for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true }))
    return {}
  }
}
export const LOOK = `globalThis.look || (${PAGE})()`
