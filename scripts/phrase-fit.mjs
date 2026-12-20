// Audition a *listened* phrase against a rough cut. Cues are seconds on the
// unmodified song. Handles are approved 60 fps edits BEFORE the whole cluster.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const frame = n => Number.isSafeInteger(n) && n >= 0
const round = x => Math.round(x * 1000) / 1000

export function fitPhrase({ groups, start, duration, tail, fps = 60 }) {
  if (fps !== 60 || !Array.isArray(groups) || !groups.length || !frame(tail) || !tail ||
      !Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= start)
    throw Error('Expected 60 fps, start/duration in seconds, groups and a positive tail in frames.')
  let shifted = 0, prev = -1, last = -1, lastCue = -1
  const edits = []
  for (const { events, handle = [0, 0], role } of groups) {
    if (!Array.isArray(events) || !events.length || !Array.isArray(handle) ||
        handle.length !== 2 || !handle.every(Number.isSafeInteger) || handle[0] > handle[1])
      throw Error('Invalid cluster or range of approved frames.')
    const first = events[0].frame
    for (const { frame: at, cue } of events) {
      if (!frame(at) || at <= prev || (cue != null && (!Number.isFinite(cue) ||
          cue < start || cue >= duration || cue <= lastCue)))
        throw Error('Events and distinct audible cues must each increase.')
      prev = at
      if (cue != null) lastCue = cue
    }
    // Protect the actual trigger spacing even if the beat would prefer a
    // different interval. Never borrow from an adjacent firefight.
    const lo = Math.max(handle[0], last + 1 - first - shifted)
    if (lo > handle[1]) throw Error('Handles would overlap the preceding action.')
    const anchor = events.find(e => e.cue != null)
    const want = anchor ? Math.round((anchor.cue - start) * fps) - anchor.frame - shifted : 0
    const change = Math.max(lo, Math.min(want, handle[1]))
    shifted += change
    const hits = events.map(({ frame: original, cue, name }) => {
      const output = original + shifted
      const song = start + output / fps
      return { name, original, output, song: round(song), cue,
        errorFrames: cue == null ? null : round((song - cue) * fps) }
    })
    last = hits.at(-1).output
    edits.push({ role, change, limited: change !== want, hits })
  }
  const frames = last + tail
  if (start + frames / fps > duration + 1e-8) throw Error('Insufficient song tail.')
  const errors = edits.flatMap(e => e.hits).filter(h => h.errorFrames != null)
    .map(h => Math.abs(h.errorFrames))
  return { start, frames, end: round(start + frames / fps), edits,
    withinTwoFrames: errors.filter(e => e <= 2).length, marked: errors.length,
    worstFrames: errors.length ? Math.max(...errors) : null }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const choices = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''))
  const result = choices.map(({ title, ...sheet }) => {
    try { return { title, ...fitPhrase(sheet) } }
    catch (error) { return { title, error: error.message } }
  })
  console.log(JSON.stringify(result, null, 2))
  if (!result.length || result.every(r => r.error)) process.exitCode = 1
}
