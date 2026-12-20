import { langTagsIn } from '~/utils/language'

export type TocEntry = {
  level: number
  href: string
  html: string
  isTitle?: boolean
}

type TocNode = TocEntry & { children: TocNode[] }

export function tocLabel(text: string): string {
  const stripped = text.trim().replace(/^\d+(?:\.\d+)*\.\s*/, '')
  // A heading that is only a number would leave a link with no name
  return langTagsIn(stripped || text.trim())
}

/** The contents menu's style, with room for its widest number */
export function tocStyle(toc: TocEntry[]) {
  // The widest contents number's width: a digit is 1ch, a dot a little over half
  const tocCounts = [0, 0, 0]
  let tocNumberWidth = 0
  for (const { level, isTitle } of toc) {
    const i = level - 2
    if (!isTitle) tocCounts[i]++
    tocCounts.fill(0, i + 1)
    if (isTitle) continue
    const digits = tocCounts.slice(0, i + 1).join('').length
    tocNumberWidth = Math.max(tocNumberWidth, digits + (i + 1) * 0.6)
  }
  return tocNumberWidth
    ? `--toc-number-width: ${tocNumberWidth.toFixed(1)}ch`
    : undefined
}

/** The contents as nested lists, for txt, which has no CSS to indent a flat one */
export function nestedTocHtml(entries: TocEntry[], lang: string) {
  const top: TocNode[] = []
  const open: TocNode[] = []
  for (const entry of entries) {
    const node = { ...entry, children: [] }
    while (open.length && open.at(-1)!.level >= node.level) open.pop()
    ;(open.at(-1)?.children ?? top).push(node)
    open.push(node)
  }
  const list = (nodes: TocNode[], attrs = ''): string =>
    `<ol${attrs}>${nodes
      .map(
        ({ href, html, children }) =>
          `<li><a href="${href}">${html}</a>${children.length ? list(children) : ''}</li>`
      )
      .join('')}</ol>`
  return list(top, ` lang="${lang}"`)
}
