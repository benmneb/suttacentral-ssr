/**
 * Draws the maps on txt's /map as text, from the committed map-base.svg and
 * map.json, so rerun it after `pnpm build-map`.
 *
 * - src/constants/map-ascii.json: an overview with present-day countries and
 *   towns, then a map per layer, cut to its places, with each place's key.
 *   Places in one cell share a key, and an area is filled with its own
 *
 * Run: pnpm build-ascii-map
 */

import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Point = [number, number]
type Box = { x0: number; y0: number; x1: number; y1: number }
type Grid = string[][]

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// Narrow enough for an 80-column terminal, after a text browser's margins
const COLS = 72
const MAX_ROWS = 30
// A terminal cell is about twice as tall as it is wide
const CELL_ASPECT = 2
// SVG units, so only the big rivers, which the small ones would bury
const MIN_RIVER_LENGTH = 60
// Cells around a layer's places, so the ones at its edges aren't on them
const MARGIN = 2
const SEA = '~'
const KEYS = '123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'

const svg = await readFile(join(ROOT, 'src/assets/map-base.svg'), 'utf8')
const map = JSON.parse(
  await readFile(join(ROOT, 'src/constants/map.json'), 'utf8')
)

/** A path's subpaths as absolute points, for the M, L, H, V and Z it's drawn with */
function parsePath(d: string): Point[][] {
  const paths: Point[][] = []
  let current: Point[] = []
  let x = 0
  let y = 0
  for (const [, command, args] of d.matchAll(
    /([MmLlHhVvZz])([^MmLlHhVvZz]*)/g
  )) {
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number)
    const relative = command === command.toLowerCase()
    switch (command.toUpperCase()) {
      case 'M':
      case 'L':
        for (let i = 0; i < n.length; i += 2) {
          x = relative ? x + n[i] : n[i]
          y = relative ? y + n[i + 1] : n[i + 1]
          if (command.toUpperCase() === 'M' && i === 0) {
            if (current.length) paths.push(current)
            current = []
          }
          current.push([x, y])
        }
        break
      case 'H':
        for (const v of n) current.push([(x = relative ? x + v : v), y])
        break
      case 'V':
        for (const v of n) current.push([x, (y = relative ? y + v : v)])
        break
      case 'Z':
        if (current.length) {
          current.push(current[0])
          ;[x, y] = current[0]
        }
        break
    }
  }
  if (current.length) paths.push(current)
  return paths
}

function pathById(id: string): Point[][] {
  const d = svg.match(new RegExp(`<path id="${id}"[^>]* d="([^"]*)"`))?.[1]
  if (!d) throw new Error(`No #${id} in map-base.svg`)
  return parsePath(d)
}

const length = (line: Point[]) =>
  line
    .slice(1)
    .reduce(
      (sum, [x, y], i) => sum + Math.hypot(x - line[i][0], y - line[i][1]),
      0
    )

/** Nonzero, as SVG fills, so where two of the land's rings overlap is still land */
function isInside([px, py]: Point, rings: Point[][]): boolean {
  let winding = 0
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1]
      const [bx, by] = ring[i]
      const side = (bx - ax) * (py - ay) - (px - ax) * (by - ay)
      if (ay <= py && by > py && side > 0) winding++
      else if (ay > py && by <= py && side < 0) winding--
    }
  }
  return winding !== 0
}

const land = pathById('land')
const rivers = pathById('rivers').filter(
  river => length(river) >= MIN_RIVER_LENGTH
)

/** A grid over `box`, as wide as COLS, with its cells' size and position */
class TextMap {
  x0: number
  y0: number
  cell: number
  cellHeight: number
  rows: number
  grid: Grid
  labelled = new Set<string>()

  constructor(box: Box, margin = 0) {
    const width = box.x1 - box.x0
    const height = box.y1 - box.y0
    this.cell = Math.max(
      width / (COLS - 2 * margin),
      height / ((MAX_ROWS - margin) * CELL_ASPECT)
    )
    this.cellHeight = this.cell * CELL_ASPECT
    this.rows = Math.ceil(height / this.cellHeight) + margin
    // Centred, when the height is what limits it
    this.x0 = box.x0 - (COLS * this.cell - width) / 2
    this.y0 = box.y0 - (margin / 2) * this.cellHeight
    this.grid = Array.from({ length: this.rows }, (_, row) =>
      Array.from({ length: COLS }, (_, col) =>
        isInside(this.centre(col, row), land) ? ' ' : SEA
      )
    )
    this.drawLines(rivers)
  }

  centre(col: number, row: number): Point {
    return [
      this.x0 + (col + 0.5) * this.cell,
      this.y0 + (row + 0.5) * this.cellHeight,
    ]
  }

  toCell([x, y]: Point): Point | null {
    const col = Math.floor((x - this.x0) / this.cell)
    const row = Math.floor((y - this.y0) / this.cellHeight)
    return col >= 0 && col < COLS && row >= 0 && row < this.rows
      ? [col, row]
      : null
  }

  set([col, row]: Point, char: string) {
    this.grid[row][col] = char
  }

  /** Each cell a line crosses, set to the line's direction across it, or to `char` */
  drawLines(lines: Point[][], char?: string) {
    const step = this.cell / 4
    for (const line of lines) {
      const points: Point[] = []
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1]
        const [bx, by] = line[i]
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(bx - ax, by - ay) / step)
        )
        for (let s = 0; s < steps; s++)
          points.push([
            ax + ((bx - ax) * s) / steps,
            ay + ((by - ay) * s) / steps,
          ])
      }
      points.push(line.at(-1)!)

      let entered = points[0]
      let at = this.toCell(entered)
      const mark = (to: Point) => {
        if (!at || this.grid[at[1]][at[0]] === SEA) return
        const dx = (to[0] - entered[0]) / this.cell
        const dy = (to[1] - entered[1]) / this.cellHeight
        this.set(at, char ?? lineChar(dx, dy))
      }
      for (const point of points) {
        const next = this.toCell(point)
        if (next?.[0] === at?.[0] && next?.[1] === at?.[1]) continue
        mark(point)
        entered = point
        at = next
      }
      mark(points.at(-1)!)
    }
  }

  /** `text` written over the rivers at a point, after `marker` if there is one, if it fits on land between other labels */
  label(at: Point, text: string, marker?: string) {
    const cell = this.toCell(at)
    if (!cell) return
    const [col, row] = cell
    const chars = [...(marker ? `${marker} ${text}` : text)]
    const start = marker ? col : col - Math.floor(chars.length / 2)
    if (start < 0 || start + chars.length > COLS) return
    // A cell either side, so labels don't run together
    for (let c = start - 1; c <= start + chars.length; c++)
      if (this.labelled.has(`${c},${row}`)) return
    for (let c = start; c < start + chars.length; c++)
      if (this.grid[row][c] === SEA) return
    chars.forEach((char, i) => {
      this.grid[row][start + i] = char
      this.labelled.add(`${start + i},${row}`)
    })
  }

  toRows() {
    return this.grid.map(row => row.join('').trimEnd())
  }
}

/** The character for a line across a cell, by its slope in cells */
function lineChar(dx: number, dy: number): string {
  const slope = dy / dx
  if (!Number.isFinite(slope) || Math.abs(slope) > 2) return '|'
  if (Math.abs(slope) < 0.5) return '-'
  return slope > 0 ? '\\' : '/'
}

function boxOf(points: Point[]): Box {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  }
}

const [vx, vy, vw, vh] = map.viewBox.split(' ').map(Number)
const view: Box = { x0: vx, y0: vy, x1: vx + vw, y1: vy + vh }
const inView = ([x, y]: Point) =>
  x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1
const overview = new TextMap(view)
for (const country of map.countries)
  overview.label([country.x, country.y], country.name.toUpperCase())
for (const town of map.towns.filter((town: any) => town.major))
  overview.label([town.x, town.y], town.name, '+')

const shapeOf = (place: any) => pathById(place.id.replace('place', 'shape'))

const layers = map.layers.flatMap((layer: any) => {
  const onMap = layer.places.filter((place: any) => place.shape)
  if (!onMap.length) return []

  // Not those beyond the subcontinent, ie Yona's Greece, which leave the rest too small to read
  const points: Point[] = onMap
    .flatMap((place: any) =>
      place.shape.type === 'point'
        ? [[place.shape.x, place.shape.y]]
        : shapeOf(place).flat()
    )
    .filter(inView)
  const textMap = new TextMap(boxOf(points), MARGIN)
  const keys: Record<string, string> = {}
  const keyOfCell = new Map<string, string>()
  let next = 0
  const newKey = () => KEYS[next++] ?? '*'

  for (const place of onMap) {
    if (place.shape.type !== 'area') continue
    const rings = shapeOf(place)
    const key = newKey()
    let filled = false
    for (let row = 0; row < textMap.rows; row++)
      for (let col = 0; col < COLS; col++)
        if (
          textMap.grid[row][col] !== SEA &&
          isInside(textMap.centre(col, row), rings)
        ) {
          textMap.set([col, row], key)
          filled = true
        }
    // Too small to fill a cell, so marked where it is
    const at = textMap.toCell([place.shape.x, place.shape.y])
    if (!filled && at) textMap.set(at, key)
    if (filled || at) keys[place.id] = key
    else next--
  }

  for (const place of onMap)
    if (place.shape.type === 'line') textMap.drawLines(shapeOf(place), '.')

  for (const place of onMap) {
    if (place.shape.type !== 'point') continue
    const at = textMap.toCell([place.shape.x, place.shape.y])
    if (!at) continue
    const cell = at.join()
    const key = layer.ordered
      ? newKey()
      : (keyOfCell.get(cell) ?? keyOfCell.set(cell, newKey()).get(cell)!)
    textMap.set(at, key)
    keys[place.id] = key
  }

  return [{ name: layer.name, rows: textMap.toRows(), keys }]
})

await writeFile(
  join(ROOT, 'src/constants/map-ascii.json'),
  `${JSON.stringify({ overview: overview.toRows(), layers }, null, 2)}\n`
)
