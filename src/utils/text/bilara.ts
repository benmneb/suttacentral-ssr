import {
  bilaraMarkup,
  splitBracketedLinks,
  swapPrivateUse,
  tidySegmentedHtml,
  uidIsInRange,
  uidToTitle,
} from '~/utils/strings'
import { simplifiedHtml } from '~/utils/hans'

type Options = {
  transliterated?: Record<string, string> | null
  lowerAcronym: string
  isRangeSutta: boolean
  isRootText: boolean
  hans: boolean
}

/**
 * Mends the api's segmented text in place, and narrows a range response to the
 * document that gets shown
 */
export function prepareBilara(
  bilaraData: any,
  { transliterated, lowerAcronym, isRangeSutta, isRootText, hans }: Options
) {
  let numberedKey: string | null = null // where an untitled sutta's number goes

  if (transliterated && bilaraData.root_text) {
    for (const key in bilaraData.root_text) {
      if (key in transliterated) bilaraData.root_text[key] = transliterated[key]
    }
  }

  for (const texts of [bilaraData.root_text, bilaraData.translation_text]) {
    for (const key in texts)
      texts[key] = bilaraMarkup(swapPrivateUse(texts[key]))
  }
  for (const key in bilaraData.variant_text) {
    bilaraData.variant_text[key] = swapPrivateUse(bilaraData.variant_text[key])
  }
  // A space left a link dead, as DN 16's "/sn47.14 /en/sujato" once was
  for (const key in bilaraData.comment_text) {
    bilaraData.comment_text[key] = splitBracketedLinks(
      swapPrivateUse(bilaraData.comment_text[key])
    ).replace(
      /href=(['"])([^'"]*\s[^'"]*)\1/g,
      (_: string, quote: string, url: string) =>
        `href=${quote}${url.replace(/\s+/g, '')}${quote}`
    )
  }

  // As .net has them: no whitespace (dn33:1.11.85), no id the text has (pdhp2)
  if (bilaraData.reference_text) {
    const ids = new Set<string>()
    for (const html of Object.values<string>(bilaraData.html_text ?? {})) {
      for (const [, id] of html.matchAll(/\bid=['"]([^'"]+)/g)) ids.add(id)
    }
    for (const key in bilaraData.reference_text) {
      bilaraData.reference_text[key] = bilaraData.reference_text[key]
        .replace(/\s+/g, '')
        .split(',')
        .filter((ref: string) => ref && !ids.has(ref))
        .join(',')
    }
  }

  // The bilara keys are what can actually be isolated. Usually that's one
  // prefix per sutta (an1.1:…, an1.2:…), but some ranges are a single document
  // keyed by the range itself (sn45.50-54:…) and some nest a sub-range inside a
  // wider one (an1.175-186:… inside range_uid an1.170-187). Either way the
  // containing document is the smallest thing there is to show - as on .net
  const keyPrefixes: string[] = [
    ...new Set<string>(
      bilaraData.keys_order.map((key: string) =>
        key.split(':')[0].toLowerCase()
      )
    ),
  ]
  const displayedUid: string | null =
    keyPrefixes.find(prefix => prefix === lowerAcronym) ??
    keyPrefixes.find(prefix => uidIsInRange(lowerAcronym, prefix)) ??
    null

  if (isRangeSutta && displayedUid) {
    const isRangeHeader = (key: string) =>
      bilaraData.html_text[key]?.includes("class='range'") ||
      bilaraData.html_text[key]?.includes("class='range-title'") ||
      bilaraData.html_text[key]?.includes("class='subdivision'")
    const isOwn = (key: string) =>
      key.split(':')[0].toLowerCase() === displayedUid
    const matchKey = (key: string) => isOwn(key) || isRangeHeader(key)
    bilaraData.keys_order = bilaraData.keys_order.filter(matchKey)
    for (const prop of [
      'html_text',
      'root_text',
      'translation_text',
      'comment_text',
      'variant_text',
      'reference_text',
    ]) {
      if (!bilaraData[prop]) continue
      bilaraData[prop] = Object.fromEntries(
        Object.entries(bilaraData[prop]).filter(([key]) => matchKey(key))
      )
    }

    // An untitled sutta takes its number as a title, ie a Dhp verse's is Pāli only
    if (displayedUid === lowerAcronym) {
      const number = uidToTitle(lowerAcronym)
      const titleKey = bilaraData.keys_order.find(
        (key: string) =>
          isOwn(key) &&
          bilaraData.html_text[key]?.includes("class='sutta-title'")
      )
      const texts = isRootText
        ? bilaraData.root_text
        : bilaraData.translation_text
      if (titleKey && texts) {
        if (!texts[titleKey]?.trim()) texts[titleKey] = number
      } else if (!titleKey) {
        numberedKey =
          bilaraData.keys_order.find(
            (key: string) => isOwn(key) && !isRangeHeader(key)
          ) ?? null
        if (numberedKey) {
          bilaraData.html_text[numberedKey] = bilaraData.html_text[
            numberedKey
          ].replace(
            /^(?:<article id=(['"])[^'"]*\1>)?/,
            (opening: string) =>
              `${opening}<h2 class='sutta-title'>${number}</h2>`
          )
        }
      }
    }
  }

  tidySegmentedHtml(bilaraData)

  if (hans) {
    for (const texts of [bilaraData.root_text, bilaraData.variant_text]) {
      for (const key in texts) texts[key] = simplifiedHtml(texts[key])
    }
  }

  return { displayedUid, keyPrefixes, numberedKey }
}
