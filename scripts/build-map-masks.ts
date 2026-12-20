/**
 * Writes PNG masks of map-base.svg's land, rivers, borders and each region's
 * and journey's outline, for where inline SVG is off, as in Tor Browser's
 * Safest level. The pages colour them with the same variables as the SVG, so
 * only browsers that can't draw the SVG fetch them.
 *
 * - src/assets/map-masks/*.png: each one's alpha, cut to its own box
 * - src/constants/map-masks.json: each one's box, in map units
 *
 * Uses Brave or Chrome, whichever is installed, or `BROWSER_PATH`, or else
 * the Chrome Headless Shell the tests download.
 *
 * Run: pnpm build-map-masks, after pnpm build-map
 */

import { Browser, install } from '@puppeteer/browsers'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import puppeteer from 'puppeteer-core'
import { PUPPETEER_REVISIONS } from 'puppeteer-core/internal/revisions.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src', 'assets', 'map-masks')

// Pixels per map unit: /map's first view and the mini maps show about 5 or 6
const SCALE = 5

const BROWSERS = [
  process.env.BROWSER_PATH,
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

type Box = [number, number, number, number]
type Layer = { name: string; d: string; stroke?: number; dash?: number[] }

const svg = await readFile(join(ROOT, 'src', 'assets', 'map-base.svg'), 'utf8')
const map = JSON.parse(
  await readFile(join(ROOT, 'src', 'constants', 'map.json'), 'utf8')
)

const pathOf = (id: string) =>
  svg.match(new RegExp(`<path id="${id}"[^>]* d="([^"]+)"`))![1]

// Widths in pixels, as the SVG's strokes don't scale
const layers: Layer[] = [
  { name: 'land', d: pathOf('land') },
  { name: 'rivers', d: pathOf('rivers'), stroke: 1 },
  { name: 'borders', d: pathOf('borders'), stroke: 1, dash: [4, 3] },
  ...[...svg.matchAll(/<path id="(shape-[\d-]+)"[^>]* d="([^"]+)"/g)].map(
    ([, name, d]) => {
      const place = map.layers
        .flatMap((layer: any) => layer.places)
        .find((place: any) => place.id === name.replace('shape', 'place'))
      return place?.shape.type === 'line'
        ? { name, d, stroke: 2.5 }
        : { name, d }
    }
  ),
]

// The land, rivers and borders are cut to what /map first shows and the mini maps' views
const views: Box[] = [
  map.viewBox.split(' ').map(Number),
  ...Object.values<{ view: string }>(map.places).map(
    ({ view }) => view.split(' ').map(Number) as Box
  ),
]
const clip = {
  left: Math.min(...views.map(([x]) => x)),
  top: Math.min(...views.map(([, y]) => y)),
  right: Math.max(...views.map(([x, , w]) => x + w)),
  bottom: Math.max(...views.map(([, y, , h]) => y + h)),
}

/** An 8-bit PNG whose palette is black at every opacity, so each pixel is its alpha */
function alphaPng(width: number, height: number, alpha: Uint8Array) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 3, 0, 0, 0], 8)
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) {
    rows.set(alpha.subarray(y * width, (y + 1) * width), y * (width + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('PLTE', Buffer.alloc(256 * 3)),
    chunk('tRNS', Buffer.from(Array.from({ length: 256 }, (_, i) => i))),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Buffer) {
  let c = 0xffffffff
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const executablePath =
  BROWSERS.find(file => file && existsSync(file)) ??
  (
    await install({
      browser: Browser.CHROMEHEADLESSSHELL,
      buildId: PUPPETEER_REVISIONS['chrome-headless-shell'],
      cacheDir: join(ROOT, 'node_modules', '.cache', 'puppeteer'),
    })
  ).executablePath
const profile = await mkdtemp(join(tmpdir(), 'scx-masks-'))
const browser = await puppeteer.launch({
  executablePath,
  userDataDir: profile,
  headless: true,
})

try {
  const page = await browser.newPage()
  await page.setContent('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>')
  await rm(OUT, { recursive: true, force: true })
  await mkdir(OUT, { recursive: true })
  const boxes: Record<string, Box> = {}

  for (const layer of layers) {
    const { box, width, height, alpha } = await page.evaluate(
      ({ layer, clip, scale }) => {
        const path = document.querySelector('path')!
        path.setAttribute('d', layer.d)
        const bbox = path.getBBox()
        const pad = (layer.stroke ?? 0) / scale
        const left = Math.max(bbox.x - pad, clip.left)
        const top = Math.max(bbox.y - pad, clip.top)
        const right = Math.min(bbox.x + bbox.width + pad, clip.right)
        const bottom = Math.min(bbox.y + bbox.height + pad, clip.bottom)
        // On whole pixels, so a mask's box is exactly its image's
        const x = Math.floor(left * scale) / scale
        const y = Math.floor(top * scale) / scale
        const width = Math.ceil((right - x) * scale)
        const height = Math.ceil((bottom - y) * scale)

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')!
        context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale)
        const shape = new Path2D(layer.d)
        if (layer.stroke) {
          context.lineWidth = layer.stroke / scale
          context.lineJoin = 'round'
          context.lineCap = 'round'
          context.setLineDash((layer.dash ?? []).map(n => n / scale))
          context.stroke(shape)
        } else {
          context.fill(shape)
        }
        const pixels = context.getImageData(0, 0, width, height).data
        let alpha = ''
        for (let i = 3; i < pixels.length; i += 4) {
          alpha += String.fromCharCode(pixels[i])
        }
        return {
          box: [x, y, width / scale, height / scale],
          width,
          height,
          alpha: btoa(alpha),
        }
      },
      { layer, clip, scale: SCALE }
    )
    await writeFile(
      join(OUT, `${layer.name}.png`),
      alphaPng(width, height, Buffer.from(alpha, 'base64'))
    )
    boxes[layer.name] = box.map(n => Math.round(n * 100) / 100) as Box
  }

  await writeFile(
    join(ROOT, 'src', 'constants', 'map-masks.json'),
    `${JSON.stringify(boxes, null, 2)}\n`
  )
  console.log(
    `Wrote ${layers.length} masks to src/assets/map-masks/ and their boxes to src/constants/map-masks.json`
  )
} finally {
  await browser.close()
  await rm(profile, { recursive: true, force: true })
}
