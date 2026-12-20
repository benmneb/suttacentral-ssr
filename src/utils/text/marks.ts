import { t } from '~/i18n'

const HIGHLIGHT_CLASSES = [
  'kamma',
  'patimokkha',
  'suttanta',
  'jataka',
  'nidana',
  'padabhajaniya',
  'cakka',
  'anapatti',
  'vinaya-vinita',
  'term',
  'gloss',
  'supplied2?',
  'surplus',
  'var',
  'corr(?:ected)?',
  'unclear',
  'expanded',
  'metre',
]

const highlightMarkup = (classes: string[]) =>
  new RegExp(
    `class=['"](?:[^'"]*\\s)?(?:${classes.join('|')})['"\\s]|data-(?:counter|doxy|direction)=`
  )

/** Markup the "Highlight text-critical details" setting styles, in text.css */
const SEGMENTED_MARKUP = highlightMarkup([...HIGHLIGHT_CLASSES, 'rule'])
const LEGACY_MARKUP = highlightMarkup(HIGHLIGHT_CLASSES)

/** Whether the text has anything the highlighting setting would show */
export function hasHighlightMarkup(
  isSegmented: boolean,
  bilaraData: any,
  legacyHtml: string
) {
  if (isSegmented) {
    return [
      bilaraData.html_text,
      bilaraData.root_text,
      bilaraData.translation_text,
    ].some(texts =>
      Object.values((texts ?? {}) as Record<string, string>).some(html =>
        SEGMENTED_MARKUP.test(html)
      )
    )
  }
  return LEGACY_MARKUP.test(legacyHtml)
}

// Here, not in text.css, as the marks are named in the reader's language
export const markLabels = (userLanguage: string) =>
  `:root { ${Object.entries({
    nidana: 'viewoption:markNidana',
    padabhajaniya: 'viewoption:markPadabhajaniya',
    cakka: 'viewoption:markCakka',
    anapatti: 'viewoption:markAnapatti',
    'vinaya-vinita': 'viewoption:markVinayaVinita',
    kamma: 'viewoption:markKamma',
    patimokkha: 'viewoption:markPatimokkha',
    rule: 'viewoption:markRule',
    suttanta: 'viewoption:markSuttanta',
    jataka: 'viewoption:markJataka',
    orthodox: 'viewoption:markOrthodox',
    heterodox: 'viewoption:markHeterodox',
    forward: 'viewoption:markForward',
    reverse: 'viewoption:markReverse',
    supplied: 'viewoption:markSupplied',
    surplus: 'viewoption:markSurplus',
    variant: 'viewoption:variant',
    corrected: 'viewoption:markCorrected',
    unclear: 'viewoption:markUnclear',
  })
    .map(
      ([name, key]) =>
        `--${name}-label: ${JSON.stringify(t(userLanguage, key))};`
    )
    .join(' ')} }`
