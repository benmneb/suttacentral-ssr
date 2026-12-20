import {
  acronymOf,
  PARALLEL_TYPES,
  parallelType,
  parseParallelKey,
} from '~/utils/parallels'
import { uidIsInRange } from '~/utils/strings'

/**
 * A passage the "Show parallels" setting brackets in the margin. The api keys
 * a parallel to where it starts, so it runs to the end of that section
 */
export type ParallelRun = {
  start: number // indexes into shownKeys
  end: number
  type: string // the strongest of them, which the bracket is drawn as
  label: string
  groups: [string, any[]][] // type, parallels
  lane: number // 0 is closest to the text
}

// The keys sharing all but its last number
function sectionOf(key: string) {
  const [uid, ref] = key.split(':')
  return ref.includes('.') ? `${uid}:${ref.replace(/\.[^.]+$/, '')}` : key
}

const BLOCK_END = /\{\}.*<\/(?:p|blockquote|li|h\d|header|section|article)>/

const rank = (type: string) =>
  (PARALLEL_TYPES as readonly string[]).indexOf(type) >>> 0 // unknown last

/**
 * The parallels' brackets, each in a lane, and the keys of the segments they
 * start or end on, so they can be anchored to them
 */
export function findParallelRuns(
  shownKeys: string[],
  bilaraData: any,
  parallelsData: any,
  suttaplexEntry: any
) {
  const shownIndex = new Map(shownKeys.map((key, i) => [key, i]))
  const referenceIndex = new Map<string, number>()
  shownKeys.forEach((key, i) => {
    const uid = key.split(':')[0]
    for (const id of (bilaraData.reference_text?.[key] ?? '').split(',')) {
      if (id.trim()) referenceIndex.set(`${uid}:${id.trim()}`, i)
    }
  })

  function findShown(uid: string, ref: string) {
    return (
      shownIndex.get(`${uid}:${ref}`) ?? referenceIndex.get(`${uid}:${ref}`)
    )
  }

  // The end of the section `i` starts, or of the paragraph or verse it's in
  function passageEnd(i: number) {
    const section = sectionOf(shownKeys[i])
    const inSection = (j: number) =>
      !!shownKeys[j] && sectionOf(shownKeys[j]) === section
    let end = i
    while (inSection(end + 1)) end++
    // Sections can open with a heading at .0, so .1 starts one too
    if (!inSection(i - 1) || /\.[01]$/.test(shownKeys[i])) return end
    while (i < end && !BLOCK_END.test(bilaraData.html_text[shownKeys[i]])) i++
    return i
  }

  // Every key of it on screen, or of the suttas a range key like sn12.1-2 covers
  function wholeTextSpan(base: string) {
    const covered = shownKeys
      .map((key, i) => [key.split(':')[0], i] as const)
      .filter(([uid]) => uid === base || uidIsInRange(uid, base))
      .map(([, i]) => i)
    return covered.length ? [covered[0], covered.at(-1)!] : null
  }

  function parallelSpan(key: string) {
    const { base, start, end } = parseParallelKey(key)
    if (!start) return wholeTextSpan(base)
    const first = findShown(base, start)
    const last = findShown(base, end!)
    if (first === undefined || last === undefined || last < first) return null
    return [first, passageEnd(last)]
  }

  function spanLabel(key: string, start: number, end: number) {
    const { base, start: from } = parseParallelKey(key)
    const acronym = acronymOf(base, suttaplexEntry)
    if (!from) return acronym
    const ref = (i: number) => shownKeys[i].split(':')[1]
    const refs = start === end ? ref(start) : `${ref(start)}–${ref(end)}`
    return `${acronym}:${refs}`
  }

  const runsBySpan = new Map<string, ParallelRun>()
  for (const [key, parallels] of Object.entries(parallelsData ?? {})) {
    if (key.startsWith('_scx_') || !Array.isArray(parallels)) continue
    const span = parallelSpan(key)
    if (!span) continue
    const [start, end] = span
    const id = `${start}-${end}`
    const run: ParallelRun = runsBySpan.get(id) ?? {
      start,
      end,
      type: '',
      label: spanLabel(key, start, end),
      groups: [],
      lane: 0,
    }
    for (const parallel of parallels) {
      const type = parallelType(parallel)
      const group = run.groups.find(([t]) => t === type)
      if (group) group[1].push(parallel)
      else run.groups.push([type, [parallel]])
    }
    runsBySpan.set(id, run)
  }

  const runs = [...runsBySpan.values()].sort(
    (a, b) => a.start - b.start || b.end - a.end
  )
  for (const run of runs) {
    run.groups.sort(([a], [b]) => rank(a) - rank(b))
    run.type =
      PARALLEL_TYPES.find(type => type === run.groups[0][0]) ?? 'mention'
  }

  // Overlapping, or one ending on the line the next starts on
  function clash(a: ParallelRun, b: ParallelRun) {
    const meets = (x: ParallelRun, y: ParallelRun) =>
      x.end + 1 === y.start &&
      !BLOCK_END.test(bilaraData.html_text[shownKeys[x.end]])
    return (a.start <= b.end && b.start <= a.end) || meets(a, b) || meets(b, a)
  }

  // Like a git graph: shortest first, each in the nearest lane without a clash
  const lanes: ParallelRun[][] = []
  for (const run of runs.toSorted(
    (a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start
  )) {
    let lane = lanes.findIndex(others => !others.some(o => clash(o, run)))
    if (lane === -1) lane = lanes.push([]) - 1
    lanes[lane].push(run)
    run.lane = lane
  }

  const anchors = new Map(
    runs.flatMap(r => [r.start, r.end]).map(i => [shownKeys[i], i])
  )
  return { runs, laneCount: lanes.length, anchors }
}
