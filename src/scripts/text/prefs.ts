/**
 * User Preferences Handler
 *
 * Persists all UI preferences to cookies (view and "listen" settings).
 * Cookies read server-side to prevent layout shift, which also
 * eliminates localStorage operations for that perf.
 *
 * The voice is kept per text language.
 *
 * @requires document.cookie
 */
'use strict'

const IDS = [
  'commenter',
  'commenter-inline',
  'commenter-side',
  'rooter',
  'rooter-first',
  'rooter-look-up',
  'rooter-side',
  'segmenter',
  'segmenter-main',
  'segmenter-pts',
  'segmenter-others',
  'illustrator',
  'highlighter',
  'paralleler',
  'positioner',
  'shortcutter',
  'rate',
  'pitch',
  'auto-scroll',
]

const COOKIE_NAME = 'viewPrefs'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2 // 2 years

const voiceKey = lang => `voice-${(lang || '').split('-')[0].toLowerCase()}`
const VOICE_KEY = voiceKey(
  document.getElementById('listen-menu')?.dataset.textLang
)

function getCookiePrefs() {
  try {
    const match = document.cookie.match(
      new RegExp('(^| )' + COOKIE_NAME + '=([^;]+)')
    )
    if (match) {
      return JSON.parse(decodeURIComponent(match[2]))
    }
  } catch (e) {
    console.error('Failed to parse cookie prefs:', e)
  }
  return {}
}

function saveToCookie(prefs) {
  try {
    const value = encodeURIComponent(JSON.stringify(prefs))
    // SameSite=Lax allows server to read cookie on navigation from external links
    // (e.g., Google, bookmarks) while still preventing CSRF. Strict would block
    // the cookie on external navigation, breaking this more performant implementation.
    document.cookie = `${COOKIE_NAME}=${value};path=/;max-age=${COOKIE_MAX_AGE};SameSite=Lax`
  } catch (e) {
    console.error('Failed to save cookie prefs:', e)
  }
}

/**
 * A voice saved before they were kept per language becomes its own
 * language's voice
 */
function migrateVoice() {
  const prefs = getCookiePrefs()
  const name = prefs['voice-select']
  if (!name) return
  const voices = window.speechSynthesis?.getVoices() ?? []
  if (!voices.length) return
  const voice = voices.find(v => v.name === name)
  // Gone from the device, so it has no language to go to
  if (voice) {
    const key = voiceKey(voice.lang)
    if (!(key in prefs)) prefs[key] = name
  }
  delete prefs['voice-select']
  saveToCookie(prefs)
  applyVoice(prefs)
}

/**
 * Hands the listen script this language's voice
 */
function applyVoice(prefs) {
  const el = document.getElementById('voice-select')
  if (!el || !(VOICE_KEY in prefs)) return
  el.dataset.saved = prefs[VOICE_KEY]
  const opt = [...el.options].find(o => o.dataset.name === prefs[VOICE_KEY])
  if (opt) el.value = opt.value
}

/** Saves the voice for this language, when the reader picks it */
function saveVoice() {
  const el = document.getElementById('voice-select')
  const name = el?.options[el.selectedIndex]?.dataset.name
  if (!name) return
  const prefs = getCookiePrefs()
  prefs[VOICE_KEY] = name
  saveToCookie(prefs)
  el.dataset.saved = name
}

/**
 * Save current state of elements found on this page, but not those a
 * link's query chose
 */
function save() {
  const prefs = getCookiePrefs()

  IDS.forEach(id => {
    const el = document.getElementById(id)
    if (!el || 'fromUrl' in el.dataset) return

    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      prefs[id] = el.checked
      return
    }

    // inputs with value
    if ('value' in el) {
      prefs[id] = el.value
    }
  })

  saveToCookie(prefs)
}

/**
 * Applies saved cookie prefs to all elements, overriding any stale server-rendered HTML.
 * Except ones a link's query chose, which stand over the cookie on this page
 */
function applyPrefs() {
  const prefs = getCookiePrefs()

  // Off unless chosen without popovers, where notes show inline
  const commenter = document.getElementById('commenter')
  if (
    commenter instanceof HTMLInputElement &&
    !('popover' in HTMLElement.prototype) &&
    !('commenter' in prefs) &&
    !('fromUrl' in commenter.dataset)
  )
    commenter.checked = false

  IDS.forEach(id => {
    if (!(id in prefs)) return
    const el = document.getElementById(id)
    if (!el || 'fromUrl' in el.dataset) return
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      el.checked = Boolean(prefs[id])
    } else if (el instanceof HTMLInputElement && el.type === 'range') {
      el.value = String(prefs[id])
    }
  })
  applyVoice(prefs)
}

/** A setting the link chose that the reader changes is theirs now */
function claimFromUrl(param) {
  if (!param) return
  document
    .querySelectorAll<HTMLElement>(`[data-from-url="${param}"]`)
    .forEach(el => delete el.dataset.fromUrl)
  const url = new URL(location.href)
  url.searchParams.delete(param)
  history.replaceState(history.state, '', url)
}

// Save immediately on any preference change via event delegation
document.addEventListener('change', e => {
  if (!(e.target instanceof HTMLElement)) return
  if (e.target.id === 'voice-select') saveVoice()
  else if (IDS.includes(e.target.id)) {
    claimFromUrl(e.target.dataset.fromUrl)
    save()
  }
})
document.addEventListener('input', e => {
  if (
    e.target instanceof HTMLInputElement &&
    e.target.type === 'range' &&
    IDS.includes(e.target.id)
  )
    save()
})

// Correct any stale server-rendered HTML with current cookie values.
// Scripts that need to act on a pref at load time read it themselves rather
// than waiting on a change event from here - this runs before they do.
applyPrefs()

// The links the server makes for no JS, which the next page can do without
const savedPrefs = getCookiePrefs()
if (savedPrefs['rooter-look-up'] === 'html')
  saveToCookie({ ...savedPrefs, 'rooter-look-up': true })

migrateVoice()
window.speechSynthesis?.addEventListener?.('voiceschanged', migrateVoice)

// On BFCache restore the script doesn't re-run, so reapply via pageshow
window.addEventListener('pageshow', e => {
  if (e.persisted) applyPrefs()
})

export {}
