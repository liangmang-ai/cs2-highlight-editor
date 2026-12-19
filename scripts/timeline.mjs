// The cut plan uses absolute 60 fps frames. Edit ranges use local, unretimed
// 60 fps frames so that changing one shot never shifts later edit instructions.
function keys(value, allowed, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid ' + name)
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw Error('Unknown ' + name + ' key: ' + key)
  }
}

function speedMap(clip, speeds = []) {
  if (!Array.isArray(speeds)) throw Error('Invalid speeds for ' + clip.id)
  const segments = []
  let cursor = 0
  function append(to, speed) {
    if (to === cursor) return
    if (segments.at(-1)?.speed === speed) segments.at(-1).to = to
    else segments.push({ from: cursor, to, speed })
    cursor = to
  }
  for (const range of speeds) {
    keys(range, ['from', 'to', 'speed'], 'speed range')
    const { from, to, speed } = range
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < cursor ||
      to <= from ||
      to > clip.frames
    ) {
      throw Error('Use ordered, non-overlapping source frame ranges inside ' + clip.id)
    }
    if (!Number.isFinite(speed) || speed < 0.25 || speed > 2) {
      throw Error('Speed must be between 0.25 and 2 in ' + clip.id)
    }
    append(from, 1)
    append(to, speed)
  }
  append(clip.frames, 1)

  // Quantize boundaries, not individual durations. The renderer uses exactly
  // these lengths for both video frames and 800-sample audio blocks.
  let end = 0
  for (const segment of segments) {
    const at = Math.round(end)
    end += (segment.to - segment.from) / segment.speed
    segment.frames = Math.round(end) - at
    if (!segment.frames) throw Error('Speed segment too short in ' + clip.id)
  }
  const frames = Math.round(end)
  function map(local) {
    let output = 0
    for (const s of segments) {
      if (local < s.to) {
        output += ((local - s.from) * s.frames) / (s.to - s.from)
        break
      }
      output += s.frames
    }
    return Math.max(0, Math.min(frames - 1, Math.round(output)))
  }
  return { segments, frames, map }
}

function actions(plan, clip) {
  // Going back to fractional frame positions matters at 0.25x: rounding a
  // kill to the nearest source frame first could move the beat by two frames.
  const play = Number(/^p(\d+)_/.exec(clip.id)?.[1]) - 1
  const hits = plan.selected?.[play]?.hits?.filter((h) => h.tick >= clip.start && h.tick < clip.end)
  const local = (tick) => ((tick - clip.start) * 60) / (plan.tickRate ?? 64)
  return (clip.impacts ?? []).map((impact, i) => {
    const hit = hits?.[i]
    const fallback = impact - clip.at
    if (!hit || Math.round(local(hit.tick)) !== fallback) return { fire: fallback, impact: fallback }
    return { fire: local(hit.fire ?? hit.tick), impact: local(hit.tick) }
  })
}

function guardSpeed(segments, shots, id) {
  for (const [i, shot] of shots.entries()) {
    const previous = shots[i - 1]
    const start =
      previous && shot.impact - previous.impact <= 90 ? Math.min(previous.impact, shot.fire) : shot.fire
    if (segments.some((s) => s.speed > 1 && s.from <= shot.impact && s.to > start)) {
      throw Error('Speed-up crosses active fire or rapid transfer in ' + id)
    }
  }
}

function guardDissolve(prev, clip, firstFire) {
  const d = clip.dissolve
  if (!Number.isSafeInteger(d) || d < 0 || d > 15) throw Error('Dissolve must be 0 to 15 frames')
  if (!d) return
  if (
    !prev ||
    prev.replay ||
    clip.replay ||
    (clip.round != null && clip.source === prev.source && clip.round === prev.round)
  ) {
    throw Error('Use dissolves only between separate plays at ' + clip.id)
  }
  if (d >= clip.frames || prev.dissolve + d >= prev.frames) throw Error('Dissolves consume ' + clip.id)
  const lastHit = prev.impacts.at(-1)
  if (firstFire < d + 6 || (lastHit !== undefined && lastHit + 6 >= clip.at)) {
    throw Error('Dissolve too close to fire or impact at ' + clip.id)
  }
}

export function editTimeline(plan, edit = {}) {
  keys(edit, ['clips', 'cue'], 'edit')
  if (plan.fps !== undefined && plan.fps !== 60) throw Error('Expected a 60 fps source plan')
  const edits = edit.clips === undefined ? {} : edit.clips
  keys(
    edits,
    plan.clips.map((c) => c.id),
    'clips',
  )
  if (edit.cue !== undefined) keys(edit.cue, ['clip', 'impact'], 'cue')
  let frames = 0
  let dropFrame
  const clips = []
  for (const original of plan.clips) {
    if (original.sourceFrames !== undefined) throw Error('Apply edits to the original cut plan only')
    const settings = Object.hasOwn(edits, original.id) ? edits[original.id] : {}
    keys(settings, ['speeds', 'dissolve'], original.id)
    const { dissolve = 0 } = settings
    const { segments, frames: length, map } = speedMap(original, settings.speeds)
    const shots = actions(plan, original)
    guardSpeed(segments, shots, original.id)
    const at = frames - dissolve
    const impacts = shots.map((shot) => at + map(shot.impact))
    const clip = {
      ...original,
      sourceFrames: original.frames,
      segments,
      dissolve,
      at,
      frames: length,
      impacts,
    }
    if (original.marks)
      clip.marks = original.marks.map((mark) => ({
        ...mark,
        frame: at + map(((mark.tick - original.start) * 60) / (plan.tickRate ?? 64)),
      }))
    if (original.outcomeFrame != null) clip.outcomeFrame = at + map(original.outcomeFrame - original.at)
    const firstFire = Math.min(...shots.map((shot) => map(shot.fire)))
    guardDissolve(clips.at(-1), clip, firstFire)
    clips.push(clip)
    frames = at + length

    if (edit.cue) {
      const { clip: id, impact } = edit.cue
      if (id === clip.id && Number.isSafeInteger(impact) && impact > 0) dropFrame = impacts[impact - 1]
    } else if (dropFrame === undefined) {
      // Distinct 64-tick events can share a 60 fps frame. A clutch resolves
      // on the last one, while the other styles default to the opener.
      const source = original.impacts ?? []
      const i =
        plan.mode === 'clutch' || (plan.mode === 'auto' && plan.selected?.at(-1)?.converted)
          ? source.lastIndexOf(plan.dropFrame)
          : source.indexOf(plan.dropFrame)
      if (i !== -1) dropFrame = impacts[i]
      else if (plan.dropFrame >= original.at && plan.dropFrame < original.at + original.frames) {
        dropFrame = at + map(plan.dropFrame - original.at)
      }
    }
  }
  if (dropFrame === undefined) throw Error('Missing cue. Specify an existing clip and 1-based impact.')
  return { ...plan, frames, clips, dropFrame }
}
