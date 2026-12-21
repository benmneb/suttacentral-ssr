/** Whether a request is for the text-only site, ie txt.suttacentral.now */
export function isTxtHost(hostname: string): boolean {
  return (
    hostname.startsWith('txt.') ||
    (import.meta.env.DEV && import.meta.env.PUBLIC_TXT === '1')
  )
}

const remove = { element: (el: Element) => el.remove() }
const rule = {
  element: (el: Element) => void el.before('<hr>', { html: true }),
}
const lineBreak = {
  element: (el: Element) => void el.after('<br>', { html: true }),
}
// Lynx sets a list flush under a line of text or a <p>, but not a <div>
const inDiv = {
  element: (el: Element) => {
    el.before('<div>', { html: true })
    el.after('</div>', { html: true })
  },
}

/**
 * The page without its stylesheets, scripts and inline styles, anything that
 * needs them to work, ie popovers, the text page's settings and what scripts
 * reveal, or what is only there to be seen: icons, images and visual stand-ins
 * for screen reader text
 */
export function stripForTxt(response: Response): Response {
  const isPage = response.headers.get('content-type')?.startsWith('text/html')
  if (!response.body || !isPage) return response

  const stripped = new HTMLRewriter()
    .on('link[rel=stylesheet]', remove)
    .on('link[rel=modulepreload]', remove)
    .on('link[rel=preload]', remove)
    .on('style:not([data-keep])', remove)
    .on('script:not([data-keep])', remove)
    .on('[popover]', remove)
    .on('[popovertarget]', remove)
    .on('[hidden]', remove)
    .on('body > aside', remove)
    .on('i.icon', remove)
    .on('img', remove)
    .on('picture', remove)
    // Not with an id, which an aria-labelledby may name
    .on('span[aria-hidden="true"]:not([id]):not([data-keep])', remove)
    .on('[style]', { element: el => void el.removeAttribute('style') })
    .on('noscript', { element: el => el.removeAndKeepContent() })
    .on('figure', { element: el => el.removeAndKeepContent() })
    .on('figcaption', { element: el => void (el.tagName = 'p') })
    // Lynx starts an <article> on a new line, leaving the list number alone,
    // but garbles an <h1> right in a list item, so data-keep keeps one
    .on('li > article:not([data-keep])', {
      element: el => el.removeAndKeepContent(),
    })
    // Focusable, as txt.css lets a table scroll
    .on('table', { element: el => void el.setAttribute('tabindex', '0') })
    .on('.root-title > :first-child', lineBreak)
    // One a line, as Lynx misplaces checkboxes after accented letters
    .on('#search-options b', lineBreak)
    .on('#search-options label', lineBreak)
    .on('#pagination-prev', lineBreak)
    .on('#pagination-next', lineBreak)
    // A <p>, as w3m runs one <div> straight on from another
    .on('body > nav:not([id]) > div', {
      element: el => void (el.tagName = 'p'),
    })
    .on('body > a.skip', inDiv)
    .on('body > footer > ul', inDiv)
    .on('body > main', rule)
    .on('body > nav', rule)
    .on('body > section', rule)
    .on('body > [role=region]', rule)
    .on('body > footer', rule)
    .transform(response)
  // Not only the <meta>, as some text browsers go by the header alone
  stripped.headers.set('content-type', 'text/html; charset=utf-8')
  return stripped
}
