/**
 * Every sample page renders, as each one is rendered from SuttaCentral's API
 * as it's requested, and a page whose data is missing fails
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, it } from 'node:test'
import { fetchPages, listSome, MISSING_PAGE } from './lib/site.ts'

describe('Every sample page', () => {
  it('renders, and a missing one is a 404', async () => {
    const bad = (await fetchPages())
      .filter(
        ({ url, status }) => status !== (url === MISSING_PAGE ? 404 : 200)
      )
      .map(({ url, status }) => `${url}: ${status}`)
    assert.equal(bad.length, 0, `Pages that didn't render:\n${listSome(bad)}`)
  })
})

describe('Every icon', () => {
  it('has an emoji for where masks or SVG images are missing', () => {
    const rules = fs
      .readdirSync('src/assets')
      .filter(file => file.endsWith('.css'))
      .flatMap(file => [
        ...fs
          .readFileSync(`src/assets/${file}`, 'utf8')
          .matchAll(/([^{}]*)\{([^{}]*)\}/g),
      ])
    const names = (selectors: string[]) =>
      new Set(
        selectors.flatMap(s => [...s.matchAll(/\.i-(\w+)/g)].map(m => m[1]))
      )
    const all = names(rules.map(([, selector]) => selector))
    const withEmoji = names(
      rules
        .filter(([, , body]) => /--emoji: '[^']+'/.test(body))
        .map(([, selector]) => selector)
    )
    const missing = [...all].filter(name => !withEmoji.has(name))
    assert.deepEqual(missing, [], 'Icons with no --emoji')
  })
})
