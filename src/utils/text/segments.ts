import { t } from '~/i18n'
import { optimizedIllustration } from '~/constants/images'
import { referenceEditionName } from '~/constants/reference-editions'
import { langTag, langTagsIn } from '~/utils/language'
import {
  closeHeadingGaps,
  dropEmptyHeadings,
  headingRenumberer,
  softHyphenateTitle,
  swapPrivateUse,
  tidyLegacyHtml,
  uidToTitle,
} from '~/utils/strings'
import { referenceGroup } from '~/utils/text/references'
import { type TocEntry, tocLabel } from '~/utils/text/toc'

type Illustration = {
  segment: string
  filename: string
  creator?: string
  creation_date?: string
  alt?: string
}

type Options = {
  bilaraData: any
  suttasData: any
  isSegmented: boolean
  isRootText: boolean
  txt: boolean
  userLanguage: string
  lowerAcronym: string
  numberedKey: string | null
  shownKeys: string[]
  /** The segments a parallel's bracket starts or ends on, and their index */
  anchors: Map<string, number>
  illustrations: Map<string, Illustration[]>
  hasLegacyInfo: boolean
  scriptTag: (tag: string) => string
  linked: (html: string) => string
}

type Page = Options & {
  // Not by the key, which has characters an anchor name can't
  noteCount: number
  commentsHtml: string
  txtLegacyFooter: string
  toc: TocEntry[]
  segmentIds: Map<string, string>
  isMultiTextRange: boolean
  // A printed edition's page can start on two segments, eg t99.2.1a6 on sa1
  usedReferenceIds: Set<string>
  renumberHeading: (level: number) => number
}

// The keys that get rendered, so the ones a bracket can be anchored to
export function shownKeysOf(
  bilaraData: any,
  isRangeSutta: boolean,
  displayedUid: string | null
): string[] {
  return bilaraData.keys_order.filter(
    (key: string) =>
      bilaraData.html_text[key] &&
      (!isRangeSutta ||
        !displayedUid ||
        key.split(':')[0].toLowerCase() === displayedUid)
  )
}

export function illustrationsOf(bilaraData: any) {
  const illustrationsBySegment = new Map<string, Illustration[]>()
  for (const illustration of (bilaraData.illustrations ??
    []) as Illustration[]) {
    const { segment } = illustration
    illustrationsBySegment.set(segment, [
      ...(illustrationsBySegment.get(segment) ?? []),
      illustration,
    ])
  }
  return illustrationsBySegment
}

/**
 * The text's HTML, its notes' popovers and its table of contents, and on txt a
 * legacy text's publication info
 */
export function renderText(options: Options) {
  const { shownKeys, lowerAcronym } = options

  // A page of several texts repeats a number like 1.1, so it takes .net's whole
  // key on a range like an1.1-10 (an1.2_1.1), and elsewhere (dhp1-20) keeps the
  // short one where first used, where a .net link lands
  const isMultiTextRange =
    new Set(shownKeys.map(key => key.split(':')[0])).size > 1 &&
    /^\d+-\d+$/.test(lowerAcronym.split('.')[1] ?? '')
  const segmentIds = new Map<string, string>()
  const seenRefs = new Set<string>()
  for (const key of shownKeys) {
    const ref = key.split(':').pop()!
    if (isMultiTextRange || seenRefs.has(ref))
      segmentIds.set(key, key.replace(':', '_'))
    seenRefs.add(ref)
  }

  const page: Page = {
    ...options,
    noteCount: 0,
    commentsHtml: '',
    txtLegacyFooter: '',
    toc: [],
    segmentIds,
    isMultiTextRange,
    usedReferenceIds: new Set(),
    renumberHeading: headingRenumberer(),
  }

  const articleHTML = closeHeadingGaps(
    dropEmptyHeadings(
      langTagsIn(
        getRootLangHTML(page) || getSegmentedHTML(page) || getLegacyHTML(page)
      )
    )
  )

  const { toc } = page
  // A lone sutta title is the page title, not a table of contents
  if (toc.length === 1 && toc[0].isTitle) toc.length = 0

  return {
    articleHTML,
    commentsHtml: page.commentsHtml,
    toc,
    txtLegacyFooter: page.txtLegacyFooter,
  }
}

function anchorStyle({ anchors }: Page, key: string) {
  const i = anchors.get(key)
  return i !== undefined ? ` style="--anchor: --ps${i}"` : ''
}

function isHeadingHTML(html: string): boolean {
  return /<h[1-6][^>]*>\{\}/.test(html)
}

const withoutOrigin = (html: string) =>
  html.replace(/https:\/\/suttacentral\.net/g, '')

/** Spans, as a <figure> can't go inside the <p> they usually end */
function renderIllustrations({ illustrations }: Page, key: string) {
  return (illustrations.get(key) ?? [])
    .map(({ filename, alt = '', creator, creation_date }) => {
      const credit = [creator, creation_date].filter(Boolean).join(', ')
      return `
      <span class="illustration" role="figure">
        <img src="${optimizedIllustration(filename)}" alt="${alt.replace(/"/g, '&quot;')}" loading="lazy" decoding="async">
        ${credit ? `<span class="caption">${credit}</span>` : ''}
      </span>`
    })
    .join('')
}

/** A segment's id on txt, which has no reference spans to carry the short one */
const txtSegmentId = ({ segmentIds }: Page, key: string) =>
  segmentIds.get(key) ?? key.split(':').pop()!

/**
 * The reference span for a segment: the SuttaCentral number, then an anchor per
 * id in `reference_text` - "bj10.20, cck12.12, ms9M_53" and so on.
 * All of them, as a fragment never reaches the server
 */
function renderReferences(page: Page, key: string, ref: string) {
  const {
    bilaraData,
    segmentIds,
    isMultiTextRange,
    usedReferenceIds,
    userLanguage,
  } = page
  const ids = (bilaraData.reference_text?.[key] ?? '')
    .split(',')
    .map((id: string) => id.trim())
    .filter(Boolean)
  const id = segmentIds.get(key) ?? ref
  const html = `
      <span class="reference" id="${id}" hidden>
        <a href="#${id}" title="${t(userLanguage, 'text:segmentNumber')}">${isMultiTextRange ? key : ref}</a>
        ${ids
          .map(
            (id: string) =>
              `<a class="ref ${referenceGroup(id)}"${usedReferenceIds.has(id) ? '' : ` id="${id}"`} href="#${id}" title="${referenceEditionName(id) ?? id}">${id}</a>`
          )
          .join('')}
      </span>`
  for (const id of ids) usedReferenceIds.add(id)
  return html
}

/**
 * Record a segmented heading for the table of contents, at the level
 * `closeHeadingGaps` gives it on the page
 */
function collectHeading(page: Page, html: string, key: string, text?: string) {
  const {
    bilaraData,
    isRootText,
    renumberHeading,
    numberedKey,
    lowerAcronym,
    toc,
    txt,
  } = page
  const heading = html.match(/<h([2-4])([^>]*)>(?=\{\})/)
  // As `dropEmptyHeadings` takes it off the page
  const isDropped =
    !bilaraData.root_text?.[key]?.trim() &&
    (isRootText || !bilaraData.translation_text?.[key]?.trim())
  let level = 0
  for (const match of html.matchAll(/<h([1-6])(?=[\s>])[^>]*>(\{\})?/g)) {
    if (match[2] && isDropped) continue
    const to = renumberHeading(Number(match[1]))
    if (match.index === heading?.index) level = to
    else if (key === numberedKey && !match[2]) {
      toc.push({
        level: to,
        href: `#${lowerAcronym}`,
        html: tocLabel(uidToTitle(lowerAcronym)),
        isTitle: true,
      })
    }
  }
  if (!heading || !text?.trim()) return
  toc.push({
    level,
    href: `#${txt ? txtSegmentId(page, key) : key}`,
    html: tocLabel(text),
    // On a range page (eg an1.1-10) each sutta's own title is the only
    // structure there is, so these stay - but on a single sutta of that range
    // the one title is just the page title, and renderText drops it
    isTitle: heading[2].includes('sutta-title'),
  })
}

function txtSegment(page: Page, key: string, text: string, isHeading: boolean) {
  if (!text) return ''
  return `<span id="${txtSegmentId(page, key)}">${isHeading ? softHyphenateTitle(text) : text}</span>`
}

function getRootLangHTML(page: Page) {
  const {
    bilaraData,
    suttasData,
    isSegmented,
    isRootText,
    txt,
    userLanguage,
    scriptTag,
    linked,
  } = page
  if (!isSegmented || !isRootText) return null

  return bilaraData.keys_order
    .map((key: string) => {
      const html = bilaraData.html_text[key]
      const text = bilaraData.root_text[key]
      const comment = bilaraData.variant_text?.[key]
      const ref = key.split(':').pop()
      const commentNote = comment ? page.noteCount++ : 0

      if (!html) return ''

      collectHeading(page, html, key, text)
      const isHeading = isHeadingHTML(html)

      if (txt) return html.replace('{}', txtSegment(page, key, text, isHeading))

      const segment = `
    <span id="${key}" class="segment"${anchorStyle(page, key)}>
${renderReferences(page, key, ref)}
      ${
        text
          ? `
      <!-- This is not a translation, its the root text, the class is so it's not \`display: none\` by default. -->
      <span class="translation" lang="${scriptTag(langTag(suttasData.root_text.lang))}" translate="no">
        <span class="text">${linked(isHeading ? softHyphenateTitle(text) : text)}</span>
        ${
          comment
            ? `
        <button class="variant-btn" popovertarget="comment-${key}" style="--anchor: --note${commentNote}" aria-label="${t(userLanguage, 'viewoption:showVariantReading', { ref })}">*</button>
        <span class="inline-comment" hidden>
          ${t(userLanguage, 'viewoption:variant')} ${withoutOrigin(comment)}
        </span>
        `
            : ''
        }
      </span>
      `
          : ''
      }
${renderIllustrations(page, key)}
    </span>
  `

      if (comment) {
        page.commentsHtml += `
      <article id="comment-${key}" popover style="--anchored-to: --note${commentNote}">
        ${t(userLanguage, 'viewoption:variant')} <span lang="${scriptTag(langTag(suttasData.root_text.lang))}" translate="no">${withoutOrigin(comment)}</span>
      </article>
    `
      }

      return html.replace('{}', segment)
    })
    .join('')
}

function getSegmentedHTML(page: Page) {
  const {
    bilaraData,
    suttasData,
    isSegmented,
    isRootText,
    txt,
    userLanguage,
    scriptTag,
    linked,
  } = page
  if (!isSegmented || isRootText) return null

  return bilaraData.keys_order
    .map((key: string) => {
      const html = bilaraData.html_text[key]
      const text = bilaraData.translation_text[key]
      const rootText = bilaraData.root_text[key]
      const comment = bilaraData.comment_text?.[key]
      const variant = bilaraData.variant_text?.[key]
      const ref = key.split(':').pop()
      const commentNote = comment ? page.noteCount++ : 0
      const variantNote = variant ? page.noteCount++ : 0

      if (!html) return ''

      collectHeading(page, html, key, text)
      const isHeading = isHeadingHTML(html)

      if (txt) return html.replace('{}', txtSegment(page, key, text, isHeading))

      const segment = `
    <span id="${key}" class="segment"${anchorStyle(page, key)}>
${renderReferences(page, key, ref)}
      ${
        text
          ? `
      <span class="translation" lang="${langTag(suttasData.translation.lang)}">
        <span class="text">${text}</span>
        ${
          comment
            ? `
        <button popovertarget="comment-${key}" style="--anchor: --note${commentNote}" aria-label="${t(userLanguage, 'viewoption:showFootnote', { author: suttasData.translation.author, ref: key })}">*</button>
        <span class="inline-comment" hidden>
          <span class="sr-only">${t(userLanguage, 'viewoption:noteLabel')}</span> ${withoutOrigin(comment)}
        </span>
        `
            : ''
        }
      </span>
      `
          : ''
      }
      ${
        rootText
          ? `
      <span class="root" lang="${scriptTag(langTag(suttasData.suttaplex.root_lang))}" translate="no" hidden>
        <span class="text">${linked(isHeading ? softHyphenateTitle(rootText) : rootText)}</span>
        ${
          variant
            ? `
      <button class="variant-btn" popovertarget="variant-${key}" style="--anchor: --note${variantNote}" aria-label="${t(userLanguage, 'viewoption:showVariantReading', { ref })}">*</button>
      <span class="inline-comment" hidden>
        ${t(userLanguage, 'viewoption:variant')} ${withoutOrigin(variant)}
      </span>
      `
            : ''
        }
      </span>
      `
          : ''
      }
${renderIllustrations(page, key)}
    </span>
  `

      if (comment) {
        page.commentsHtml += `
      <article id="comment-${key}" popover style="--anchored-to: --note${commentNote}">
        ${withoutOrigin(comment)}
      </article>
    `
      }
      if (variant) {
        page.commentsHtml += `
      <article id="variant-${key}" popover style="--anchored-to: --note${variantNote}">
        ${t(userLanguage, 'viewoption:variant')} <span lang="${scriptTag(langTag(suttasData.suttaplex.root_lang))}" translate="no">${withoutOrigin(variant)}</span>
      </article>
    `
      }

      return html.replace('{}', segment)
    })
    .join('')
}

function getLegacyHTML(page: Page) {
  const { suttasData, isSegmented, hasLegacyInfo, toc, txt } = page
  if (isSegmented) return null

  let text: string = suttasData?.translation.text
  // Some come as a whole document (mn10/horner), which can't go in <main>
  const bodyStart = text.indexOf('<body')
  if (bodyStart !== -1) {
    const bodyEnd = text.lastIndexOf('</body>')
    text = text.slice(
      text.indexOf('>', bodyStart) + 1,
      bodyEnd === -1 ? undefined : bodyEnd
    )
  }

  const htmlContent = swapPrivateUse(tidyLegacyHtml(text))
    .replace(/\n/g, '')
    // Focusable, as text.css lets a table scroll
    .replace(/<table(?=[\s>])/g, '<table tabindex="0"')
    .replace(
      /class='ref ([^' ]+)/g,
      (match: string, id: string) => `${match} ${referenceGroup(id)}`
    )
  // Extract the last <footer>...</footer> (its the publication info)
  const footerParts = htmlContent.split('<footer')
  const lastFooterPart = footerParts[footerParts.length - 1]
  const footerContent = lastFooterPart.split('</footer>')[0]
  const originalFooter = hasLegacyInfo
    ? '<footer' + footerContent + '</footer>'
    : ''
  let htmlWithoutFooter = htmlContent.replace(originalFooter, '')
  if (txt) {
    // Not a <footer>, which in a region is a second contentinfo landmark
    page.txtLegacyFooter = originalFooter
      .replace('<footer', '<div')
      .replace('</footer>', '</div>')
    htmlWithoutFooter = htmlWithoutFooter.replace(
      /<a class='ref [^']*'[^>]*>[^<]*<\/a>/g,
      ''
    )
  }
  const modifiedFooter = originalFooter
    .replace('<footer', '<article id="info" popover')
    .replace('</footer>', '</article>')

  // Collect headings for the table of contents, giving them an id to anchor to
  // - legacy texts don't have any (eg pli-tv-kd1/horner has 67 bare headings)
  const renumber = headingRenumberer()
  const levels = new Map<number, number>()
  for (const match of htmlWithoutFooter.matchAll(/<h([1-6])(?=[\s>])/g)) {
    levels.set(match.index, renumber(Number(match[1])))
  }
  let n = 0
  const htmlWithHeadingIds = htmlWithoutFooter.replace(
    /<h([2-4])([^>]*)>([\s\S]*?)<\/h\1>/g,
    (
      match: string,
      level: string,
      attrs: string,
      inner: string,
      offset: number
    ) => {
      const existingId = attrs.match(/\bid=["']([^"']+)["']/)
      const id = existingId?.[1] ?? `toc-${++n}`
      if (inner.trim()) {
        toc.push({
          level: levels.get(offset)!,
          href: `#${id}`,
          html: tocLabel(inner),
        })
      }
      return existingId
        ? match
        : `<h${level}${attrs} id="${id}">${inner}</h${level}>`
    }
  )

  return txt ? htmlWithHeadingIds : htmlWithHeadingIds + modifiedFooter
}

// On the text's own element, as Lynx loses heading alignment inside a <div>
export function txtArticleHTML(
  articleHTML: string,
  textLang: string,
  isRootText: boolean
) {
  const attrs = `lang="${textLang}"${isRootText ? ' translate="no"' : ''}`
  const open = /^(\s*<(?:article|section)\b)([^>]*)>/
  if (!open.test(articleHTML)) return `<div ${attrs}>${articleHTML}</div>`
  return articleHTML.replace(
    open,
    (_, tag, rest) =>
      `${tag}${rest.replace(/\slang=(['"])[^'"]*\1/, '')} ${attrs}>`
  )
}
