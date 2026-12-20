import {
  type LookupLabels,
  type LzhMatch,
  type PaliMatch,
  cleanWord,
  definePath,
  escape,
  lzhHtml,
  PALI_WORD,
  paliHtml,
} from '~/utils/lookup-html'

/**
 * Word Lookup
 *
 * Shows what a root word means in a sheet along the bottom while "Word
 * lookup" is on, asking the server about one word at a time. ← and → or the
 * sheet's arrows go to the words either side, and Esc or a tap elsewhere
 * closes it. Without JS each word is a link into a frame instead (see
 * linkRootWords). Without popovers to show the answers in, a word goes
 * straight to its /define page instead.
 *
 * Each Pāli word gets a span as its segment is first pointed at or reached,
 * for its highlight, and a Chinese character is found where it was tapped.
 * From the keyboard each segment's root text is a tab stop while it's on,
 * and Enter looks up its first word and takes focus to the sheet.
 */
/** A Pāli word's span, or a Range of Chinese characters */
type Word = HTMLElement | Range

const toggle = document.getElementById('rooter-look-up')
const popover = document.getElementById('definition')
const main = document.querySelector('main')
// Out of the form, or a script change would turn on the no-JS links
toggle?.removeAttribute('form')
document.querySelector('#script-form > [name="look-up"]')?.remove()
if (
  toggle instanceof HTMLInputElement &&
  popover &&
  main &&
  !document.getElementById('lookup-sheet')
)
  setUpLookup(toggle, popover, main)

function setUpLookup(
  toggle: HTMLInputElement,
  popover: HTMLElement,
  main: HTMLElement
) {
  const isLzh = toggle.dataset.from === 'lzh'
  const isHans = 'hans' in toggle.dataset
  const canPop = 'popover' in HTMLElement.prototype
  // The root text: a root page's own, or a translation's beside it
  const TEXT = ".segment > :is(.translation, .root)[translate='no'] > .text"
  const HAN = /\p{Script=Han}/u
  const WORD = isLzh ? /\p{Script=Han}/gu : PALI_WORD
  const labels: LookupLabels = {
    full: popover.dataset.full ?? '{word}',
    see: popover.dataset.see ?? '{word}',
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const rangeHighlight =
    typeof CSS !== 'undefined' &&
    CSS.highlights &&
    typeof Highlight === 'function'
      ? new Highlight()
      : null
  if (rangeHighlight) CSS.highlights.set('lookup', rangeHighlight)

  const texts = main.querySelectorAll<HTMLElement>(TEXT)
  const wrapped = new WeakSet<Element>()
  // Answers so far, by what was asked, so going back over a word doesn't
  // ask again
  const answers = new Map<string, Promise<PaliMatch[] | LzhMatch[] | null>>()
  let current: Word | null = null
  let latest = 0

  popover.tabIndex = -1

  // Tab stops only while it's on
  function setTabbable() {
    for (const text of texts) {
      if (toggle.checked) {
        text.tabIndex = 0
        text.setAttribute('aria-describedby', 'definition-hint')
      } else {
        text.removeAttribute('tabindex')
        text.removeAttribute('aria-describedby')
      }
    }
  }
  setTabbable()

  toggle.addEventListener('change', () => {
    setTabbable()
    if (!toggle.checked && canPop && popover.matches(':popover-open'))
      popover.hidePopover()
  })

  /**
   * Ask the server about one word at a time, as it's tapped. Looking up
   * every word on the page in one go is more than a Worker gets the CPU
   * time for.
   */
  function lookUp(word: Word) {
    const query = queryOf(word).toString()
    if (!answers.has(query)) answers.set(query, fetchAnswer(query))
    return answers.get(query)!
  }

  async function fetchAnswer(
    query: string
  ): Promise<PaliMatch[] | LzhMatch[] | null> {
    try {
      const res = await fetch(`/api/lookup?${query}`)
      if (!res.ok) throw new Error()
      return await res.json()
    } catch {
      // Not knowing isn't an answer, so the next tap asks again
      answers.delete(query)
      return null
    }
  }

  /**
   * The Chinese characters around one within its run, up to 3 before and 7
   * after, for the terms of up to 8 that take it in
   */
  function contextOf(char: Range) {
    const node = char.startContainer as Text
    const { data } = node
    let { startOffset: start, endOffset: end } = char
    for (let i = 0; i < 3; i++) {
      const before = [...data.slice(Math.max(0, start - 2), start)].at(-1)
      if (!before || !HAN.test(before)) break
      start -= before.length
    }
    for (let i = 0; i < 7; i++) {
      const after =
        end < data.length ? String.fromCodePoint(data.codePointAt(end)!) : ''
      if (!after || !HAN.test(after)) break
      end += after.length
    }
    return rangeOf(node, start, end)
  }

  /** A Pāli word as the dictionary has it, or the Chinese character */
  function nameOf(word: Word) {
    return word instanceof Range
      ? word.toString()
      : cleanWord(word.textContent ?? '')
  }

  /**
   * What to ask the server about a word. Chinese with the characters around
   * it, and where it is among them
   */
  function queryOf(word: Word) {
    const query = new URLSearchParams({
      from: toggle.dataset.from ?? '',
      to: toggle.dataset.to ?? '',
      v: toggle.dataset.version ?? '',
    })
    if (!(word instanceof Range)) {
      query.set('word', nameOf(word))
      return query
    }
    const context = contextOf(word)
    const { data } = context.startContainer as Text
    query.set('text', data.slice(context.startOffset, context.endOffset))
    query.set(
      'at',
      String([...data.slice(context.startOffset, word.startOffset)].length)
    )
    if (isHans) query.set('hans', '1')
    return query
  }

  /** The longest term found, in place of the character it takes in */
  function termOf(char: Range, terms: LzhMatch[]) {
    const context = contextOf(char)
    const text = [
      ...(context.startContainer as Text).data.slice(
        context.startOffset,
        context.endOffset
      ),
    ]
    const [{ term, start }] = terms
    const before = text.slice(0, start).join('').length
    const length = text.slice(start, start + [...term].length).join('').length
    const offset = context.startOffset + before
    return rangeOf(context.startContainer, offset, offset + length)
  }

  function caretAt(x: number, y: number) {
    if (document.caretPositionFromPoint) {
      const position = document.caretPositionFromPoint(x, y)
      return position && { node: position.offsetNode, offset: position.offset }
    }
    const range = document.caretRangeFromPoint?.(x, y)
    return range && { node: range.startContainer, offset: range.startOffset }
  }

  function rangeOf(node: Node, start: number, end: number) {
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
  }

  /** The Chinese character tapped */
  function charAt(event: MouseEvent) {
    const caret = caretAt(event.clientX, event.clientY)
    if (!(caret?.node instanceof Text)) return null
    if (!caret.node.parentElement?.closest(TEXT)) return null
    // The caret can be either side of it
    const { data } = caret.node
    for (const offset of [caret.offset, caret.offset - 1]) {
      if (offset >= 0 && HAN.test(data[offset] ?? '')) {
        return rangeOf(caret.node, offset, offset + 1)
      }
    }
    return null
  }

  /** The text nodes of the root text, in order */
  function walker() {
    return document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
      acceptNode: node =>
        node.parentElement?.closest(TEXT)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
    })
  }

  /**
   * A segment's Pāli words, each in a span, as Safari leaves a replaced
   * highlight's range painted. One segment at a time, as Safari is slow to
   * take thousands of new elements at once
   */
  function wordsOf(text: Element) {
    if (!wrapped.has(text)) {
      wrapped.add(text)
      const nodes: Text[] = []
      const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) nodes.push(walk.currentNode as Text)
      for (const node of nodes) wrap(node)
    }
    return [...text.querySelectorAll<HTMLElement>('.word')]
  }

  function wrap(node: Text) {
    const fragment = document.createDocumentFragment()
    let at = 0
    for (const match of node.data.matchAll(WORD)) {
      if (match.index > at) fragment.append(node.data.slice(at, match.index))
      const span = document.createElement('span')
      span.className = 'word'
      span.textContent = match[0]
      fragment.append(span)
      at = match.index + match[0].length
    }
    if (!at) return
    if (at < node.data.length) fragment.append(node.data.slice(at))
    node.replaceWith(fragment)
  }

  /** The word before or after the one shown, or null at either end */
  function step(direction: number) {
    if (!current) return null
    return current instanceof Range
      ? stepChar(current, direction)
      : stepWord(current, direction)
  }

  function stepChar(char: Range, direction: number) {
    const walk = walker()
    let node: Node | null = char.startContainer
    walk.currentNode = node
    while (node) {
      const matches = [...(node as Text).data.matchAll(WORD)]
      const candidates =
        node === char.startContainer
          ? matches.filter(match =>
              direction > 0
                ? match.index >= char.endOffset
                : match.index + match[0].length <= char.startOffset
            )
          : matches
      const match = direction > 0 ? candidates[0] : candidates.at(-1)
      if (match) {
        return rangeOf(node, match.index, match.index + match[0].length)
      }
      node = direction > 0 ? walk.nextNode() : walk.previousNode()
    }
    return null
  }

  /** The Pāli word either side, in the next segment with any at the end */
  function stepWord(word: HTMLElement, direction: number) {
    const text = word.closest(TEXT)!
    const own = wordsOf(text)
    const near = own[own.indexOf(word) + direction]
    if (near) return near
    for (
      let i = [...texts].indexOf(text as HTMLElement) + direction;
      texts[i];
      i += direction
    ) {
      const words = wordsOf(texts[i])
      if (words.length) return words[direction > 0 ? 0 : words.length - 1]
    }
    return null
  }

  /** The first word of a segment's text, for one tabbed to */
  function firstWord(text: Element): Word | null {
    if (!isLzh) return wordsOf(text)[0] ?? null
    const walk = walker()
    walk.currentNode = text
    for (
      let node = walk.nextNode();
      node && text.contains(node);
      node = walk.nextNode()
    ) {
      const match = (node as Text).data.matchAll(WORD).next().value
      if (match)
        return rangeOf(node, match.index, match.index + match[0].length)
    }
    return null
  }

  function paint(word: Word) {
    if (word instanceof Range) rangeHighlight?.add(word)
    else word.classList.add('looked-up')
  }

  function clearHighlight() {
    if (current instanceof HTMLElement) current.classList.remove('looked-up')
    rangeHighlight?.clear()
  }

  /** The element a word is in */
  const elementOf = (word: Word) =>
    word instanceof Range ? word.startContainer.parentElement! : word

  /** Scrolls the word up out from under the sheet, to the middle above it */
  function keepInSight(word: Word) {
    const rect = word.getBoundingClientRect()
    // Its own top, as the menu bar and iOS Safari's toolbar can be under it
    const sheet = popover.getBoundingClientRect().top
    if (rect.top >= 0 && rect.bottom <= sheet) return
    window.scrollBy({
      top: rect.top + rect.height / 2 - sheet / 2,
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
    })
  }

  /**
   * Opens the sheet on the word at once, its answer following once the
   * server has it. The nav stays, so a button keeps its focus from word to
   * word
   */
  function open(word: string, lang: string) {
    setHelp(false)
    const section = popover.querySelector(':scope > div')!
    section.setAttribute('aria-busy', 'true')
    section.innerHTML = `<dfn lang="${lang}" translate="no">${escape(word)}</dfn>`
    const book = popover.querySelector<HTMLAnchorElement>('nav > a')
    if (book) {
      book.href = definePath(word)
      book.setAttribute('aria-label', labels.full.replace('{word}', word))
    }
    if (!popover.matches(':popover-open')) popover.showPopover()
  }

  /** The help in place of the answer, or the answer back */
  function setHelp(shown: boolean) {
    popover
      .querySelector('[data-help]')
      ?.setAttribute('aria-expanded', String(shown))
    popover.querySelector(':scope > div')!.hidden = shown
    popover.querySelector<HTMLElement>('#definition-help')!.hidden = !shown
  }

  async function show(word: Word) {
    if (!canPop) {
      location.href = definePath(nameOf(word))
      return
    }
    const search = ++latest
    clearHighlight()
    current = word
    const name = nameOf(word)
    const text = elementOf(word).closest(TEXT)
    const lang = text?.parentElement?.getAttribute('lang') ?? ''
    paint(word)
    open(name, escape(lang))
    keepInSight(word)

    const busy = word instanceof Range ? text : word
    busy?.setAttribute('aria-busy', 'true')
    const answer = await lookUp(word)
    busy?.removeAttribute('aria-busy')
    if (search !== latest || !toggle.checked) return
    if (word instanceof Range && answer?.length) {
      clearHighlight()
      current = termOf(word, answer as LzhMatch[])
      paint(current)
    }

    const section = popover.querySelector(':scope > div')!
    section.insertAdjacentHTML(
      'beforeend',
      !answer
        ? `<p>${escape(popover.dataset.failed ?? '')}</p>`
        : isLzh
          ? lzhHtml(answer as LzhMatch[], isHans, labels)
          : paliHtml(name, answer as PaliMatch[], escape(lang), labels)
    )
    section.removeAttribute('aria-busy')
  }

  function go(direction: number) {
    const word = step(direction)
    if (word) show(word)
  }

  // In the capture phase, so a tap on a word isn't also taken by listen as
  // one to read from
  main.addEventListener(
    'click',
    event => {
      const target = event.target
      if (!toggle.checked || !(target instanceof Element)) return
      if (!target.closest(TEXT) || target.closest('a[href], button')) return
      // Not a tap but the end of selecting text, which has to stay selectable
      if (!getSelection()?.isCollapsed) return
      const word = isLzh ? charAt(event) : target.closest<HTMLElement>('.word')
      if (!word) return
      event.preventDefault()
      event.stopPropagation()
      show(word)
    },
    true
  )

  main.addEventListener('pointerover', event => {
    if (isLzh || !toggle.checked) return
    const text = (event.target as Element).closest?.(TEXT)
    if (text) wordsOf(text)
  })

  // Asked on press, as the click only comes once the button is back up. Not
  // on touch, where a press is as likely the start of a scroll
  main.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || !toggle.checked || !canPop) return
    const word = isLzh
      ? charAt(event)
      : (event.target as Element).closest?.<HTMLElement>(`${TEXT} .word`)
    if (word) lookUp(word)
  })

  popover.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('button')
    if (button?.hasAttribute('data-close')) popover.hidePopover()
    else if (button?.hasAttribute('data-help'))
      setHelp(button.getAttribute('aria-expanded') !== 'true')
    else if (button?.dataset.step) go(Number(button.dataset.step))
  })

  // Before it hides, as that takes focus out of it
  popover.addEventListener('beforetoggle', event => {
    if ((event as ToggleEvent).newState !== 'closed') return
    if (current && popover.contains(document.activeElement)) {
      elementOf(current)
        .closest<HTMLElement>(TEXT)
        ?.focus({ preventScroll: true })
    }
    clearHighlight()
    current = null
    latest++
  })

  document.addEventListener('keydown', event => {
    const target = event.target as Element
    // A segment tabbed to
    if (event.key === 'Enter' && target.matches?.(TEXT)) {
      const word = toggle.checked && firstWord(target)
      if (word) {
        event.preventDefault()
        show(word)
        popover.focus({ preventScroll: true })
      }
      return
    }
    if (!canPop || !popover.matches(':popover-open')) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (target.closest?.('input, textarea, select')) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      go(event.key === 'ArrowLeft' ? -1 : 1)
    }
    if (event.key === 'Tab') tabOut(event)
  })

  /**
   * Out of either end of the sheet to the segments either side of the word,
   * as if it came straight after it rather than at the end of the page
   */
  function tabOut(event: KeyboardEvent) {
    if (!current || !popover.contains(document.activeElement)) return
    const focusable = [
      ...popover.querySelectorAll<HTMLElement>('a[href], button'),
    ].filter(el => !el.closest('[hidden]'))
    const edge = event.shiftKey
      ? [popover, focusable[0]].includes(document.activeElement as HTMLElement)
      : document.activeElement === focusable.at(-1)
    if (!edge) return
    const text = elementOf(current).closest<HTMLElement>(TEXT)
    const index = [...texts].indexOf(text!)
    const next = event.shiftKey ? text : texts[index + 1]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
}
