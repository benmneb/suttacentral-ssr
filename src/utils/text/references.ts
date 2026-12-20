import { referenceEditionName } from '~/constants/reference-editions'

/** A reference's group in the menu, as .net's M and T keys have them */
export function referenceGroup(id: string) {
  if (/^(sc|vns)/.test(id)) return 'main'
  if (/^(pts|vnp)/.test(id)) return 'pts'
  return 'others'
}

/** The reference groups a text has, and the other editions they come from */
export function textReferences(
  isSegmented: boolean,
  bilaraData: any,
  legacyHtml: string
) {
  // Every reference this text has: ids in a segmented one, classes in a legacy
  const ids: string[] = isSegmented
    ? Object.values(bilaraData.reference_text ?? {}).flatMap(v =>
        String(v)
          .split(',')
          .map(id => id.trim())
          .filter(Boolean)
      )
    : [...legacyHtml.matchAll(/class='ref ([^' ]+)/g)].map(m => m[1])
  const groups = new Set<string>(ids.map(referenceGroup))
  // Segmented texts always have their own number
  if (isSegmented) groups.add('main')

  // A line each, as the names have commas of their own
  const otherEditions = [
    ...new Set(
      ids
        .filter(id => referenceGroup(id) === 'others')
        .map(id => referenceEditionName(id) ?? id.replace(/\d.*$/, ''))
    ),
  ].join('\n')

  return {
    groups,
    // With only one group the References checkbox says it all
    hasGroups: groups.size > 1,
    otherEditions,
  }
}
