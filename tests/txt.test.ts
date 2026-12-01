/**
 * The text-only site, txt., serves every sample page with nothing but HTML,
 * its own small stylesheet and the analytics, and none of it reaches the full
 * site. `TEST_TXT=1` runs the other suites against txt. too
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { siteMetaData } from '../src/constants/meta-data.ts'
import { fetchPages, listSome, origin, txtOrigin } from './lib/site.ts'

const LEFTOVERS: Record<string, RegExp> = {
  stylesheet: /<link[^>]+rel="?stylesheet/,
  'script other than the analytics or JSON-LD':
    /<script(?![^>]*(?:data-keep|application\/ld\+json))[\s>]/,
  'style other than its own': /<style(?![^>]*data-keep)[\s>]/,
  'style attribute': /<[a-z][^>]*\sstyle=/,
  popover: /<[a-z][^>]*\spopover[\s=>]/,
  dialog: /<dialog[\s>]/,
  iframe: /<iframe[\s>]/,
  image: /<(?:img|picture|svg)[\s>]/,
  icon: /class="?icon[\s">]/,
}

describe('The text-only site', () => {
  it('leaves out styles, scripts, popovers, images and icons', async () => {
    const bad = (await fetchPages(txtOrigin())).flatMap(({ url, html }) =>
      Object.entries(LEFTOVERS)
        .filter(([, pattern]) => pattern.test(html))
        .map(([name]) => `${url}: ${name}`)
    )
    assert.equal(bad.length, 0, `Pages with leftovers:\n${listSome(bad)}`)
  })

  it(`titles its pages "@ ${siteMetaData.txtTitle}"`, async () => {
    const bad = (await fetchPages(txtOrigin()))
      .filter(({ html }) => {
        const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
        return !title.endsWith(siteMetaData.txtTitle)
      })
      .map(({ url }) => url)
    assert.equal(bad.length, 0, `Pages with the wrong title:\n${listSome(bad)}`)
  })

  it(
    'leaves the full site as it was',
    { skip: !!process.env.TEST_TXT },
    async () => {
      const bad = (await fetchPages(origin()))
        .filter(
          ({ html }) =>
            html.includes('data-keep') ||
            html.includes(`@ ${siteMetaData.txtTitle}<`)
        )
        .map(({ url }) => url)
      assert.equal(bad.length, 0, `Full pages with txt bits:\n${listSome(bad)}`)
    }
  )
})
