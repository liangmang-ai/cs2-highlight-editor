import { readFileSync } from 'node:fs'

// A normal edit has no dependency on the optional creator library. Keep the
// UID as the stable key so previously saved plans still resolve after a rename.
let catalog
export function creatorProfiles() {
  if (catalog) return catalog
  const url = new URL('../references/creators/profiles.json', import.meta.url)
  const rows = JSON.parse(readFileSync(url, 'utf8').replace(/^\uFEFF/, ''))
  const seen = new Set()
  if (!Array.isArray(rows)) throw Error('Invalid creator catalog.')
  for (const row of rows) {
    const { uid, name, editing } = row ?? {}
    if (typeof uid !== 'string' || !/^[1-9]\d*$/.test(uid) ||
        typeof name !== 'string' || !name.trim() || name.trim() !== name ||
        name === uid || seen.has(uid) || seen.has(name) || editing !== 'phrase')
      throw Error('Invalid or ambiguous creator profile.')
    seen.add(uid)
    seen.add(name)
    Object.freeze(row)
  }
  catalog = Object.freeze(rows)
  return catalog
}

export function creatorProfile(name) {
  const profile = creatorProfiles().find(row => row.uid === name || row.name === name)
  if (!profile) throw Error('Unknown creator profile. See references/creators/README.md.')
  return profile
}

export function usesPhraseTiming(plan) {
  const uid = plan.creator?.uid
  if (!uid) return false
  return creatorProfiles().some(row => row.uid === uid && row.editing === 'phrase')
}
