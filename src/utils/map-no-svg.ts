/**
 * What draws the map where inline SVG is off: map-no-svg.css, and where each
 * of map-base.svg's masks goes. Inline, and only on pages with a map, as few
 * need it
 */

import css from '~/assets/map-no-svg.css?raw'
import boxes from '~/constants/map-masks.json'

const urls = import.meta.glob<string>('../assets/map-masks/*.png', {
  query: '?no-inline',
  import: 'default',
  eager: true,
})

export const noSvgCss = css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .trim()

/** The rule for a `<use>` of map-base.svg's `name`, in that colour */
export function noSvgLayer(name: string, colour: string) {
  const [l, t, w, h] = boxes[name as keyof typeof boxes]
  const url = urls[`../assets/map-masks/${name}.png`]
  return `use[href$="#${name}"]{--l:${l};--t:${t};--w:${w};--h:${h};--m:url(${url});--c:${colour}}`
}

/** The rules for the mini maps of these places */
export function miniMapNoSvg(places: { id: string; type: string }[]) {
  return [
    noSvgCss,
    noSvgLayer('land', 'var(--map-land)'),
    noSvgLayer('rivers', 'var(--map-river)'),
    ...places
      .filter(({ type }) => type !== 'point')
      .map(({ id, type }) =>
        noSvgLayer(
          id.replace('place', 'shape'),
          type === 'area'
            ? 'color-mix(in srgb,var(--primary-color) 25%,transparent)'
            : 'var(--primary-color)'
        )
      ),
  ].join('')
}
