import { parseUidNumbers } from '~/utils/strings'

type Options = {
  keyPrefixes: string[]
  displayedUid: string | null
  lowerAcronym: string
  vaggaBegin: string
  vaggaEnd: string
}

/** The uids before and after a sutta of a range, for the page's pagination */
export function rangeNeighbours({
  keyPrefixes,
  displayedUid,
  lowerAcronym,
  vaggaBegin,
  vaggaEnd,
}: Options) {
  let prev: string | null = null
  let next: string | null = null

  // Inside the document the neighbours are known exactly, its key prefixes being
  // the siblings in order - so a nested range gets linked as the one page it is,
  // and not as whichever of its numbers happens to come next
  const shownIndex = displayedUid ? keyPrefixes.indexOf(displayedUid) : -1
  if (shownIndex > 0) prev = keyPrefixes[shownIndex - 1]
  if (shownIndex > -1 && shownIndex < keyPrefixes.length - 1)
    next = keyPrefixes[shownIndex + 1]

  // That leaves the ends of the response, where the next text along is a fetch
  // of its own, and legacy ranges, which have no keys at all. Both fall back to
  // counting by number within the vagga - from the ends of what's on screen,
  // not from the uid asked for, or "next" from sn45.50 is sn45.51, the same
  // page again
  const begin = parseUidNumbers(vaggaBegin)
  const end = parseUidNumbers(vaggaEnd)
  const shown = parseUidNumbers(displayedUid ?? lowerAcronym)
  if (begin && end && shown) {
    if (!prev && shown.start - 1 >= begin.start)
      prev = `${begin.prefix}${shown.start - 1}`
    if (!next && shown.end + 1 <= end.end)
      next = `${begin.prefix}${shown.end + 1}`
  }

  return { prev, next }
}
