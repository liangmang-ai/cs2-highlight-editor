// An optional replacement for the opening frames of an existing POV take.
// Source ticks and unretimed local frames only. Never lengthen the cut.
export function cameraCue(plan, clip) {
  const kind = clip.treatment
  if (
    clip.replay ||
    ['clutch', 'reverse'].includes(plan.mode) ||
    !['burst', 'utility', 'sequence', 'duel', 'scope'].includes(kind)
  )
    return null
  const index = Number(/^p(\d+)_\d+$/.exec(clip.id)?.[1]) - 1
  const play = plan.selected?.[index]
  const length = clip.sourceFrames ?? clip.frames
  const rate = plan.tickRate ?? 64
  if (
    !play ||
    play.converted ||
    play.paired ||
    play.defused ||
    play.clutch >= 2 ||
    !Number.isSafeInteger(clip.start) ||
    !Number.isSafeInteger(length) ||
    !(rate > 0) ||
    (plan.fps ?? 60) !== 60
  )
    return null

  const local = (tick) => ((tick - clip.start) * 60) / rate
  const hits = play.hits?.filter(
    (h) => h.tick >= clip.start && (clip.end == null ? local(h.tick) < length : h.tick < clip.end),
  )
  const first = hits?.[0]
  if (!first || first.smoke || first.blind || first.penetrated > 0 || (kind === 'duel' && !first.front))
    return null
  if (kind === 'scope' && !Number.isFinite(first.setupTick)) return null

  // A later HE death may belong to a throw before the first rifle kill.
  let lead = length
  for (const h of hits) {
    if (!Number.isFinite(h.fire) && !Number.isFinite(h.setupTick)) return null
    const setup = Math.min(h.setupTick ?? h.tick, h.fire ?? h.tick, h.tick)
    if (!Number.isSafeInteger(setup)) return null
    lead = Math.min(lead, Math.floor(local(setup)))
  }
  // Earlier missed shots or reloads may precede the recorded kill burst.
  for (const tick of play.activity ?? []) {
    if (tick >= clip.start) lead = Math.min(lead, Math.floor(local(tick)))
  }
  // Preserve the original speed and at least 20 frames of clean POV on exit.
  for (const s of clip.segments ?? []) if (s.speed !== 1) lead = Math.min(lead, s.from)
  const frames = Math.min(60, lead - 20)
  if (!Number.isSafeInteger(frames) || frames < 30) return null

  // Absolute world yaw alone says nothing about screen direction. Compare
  // nearby headings on the short arc across the -180 / +180 seam.
  const next = hits[1]
  const turn =
    next &&
    !next.smoke &&
    next.tick - first.tick <= rate * 1.5 &&
    Number.isFinite(first.yaw) &&
    Number.isFinite(next.yaw)
      ? ((next.yaw - first.yaw + 540) % 360) - 180
      : 0
  const transfer = Math.abs(turn) >= 8 && Math.abs(turn) < 150
  const move = kind === 'utility' ? 'arc' : transfer ? 'truck' : 'push'
  const bearing = transfer ? turn : Number.isFinite(first.side) ? first.side : 0
  // Positive yaw turns left. Truck/arc start on the opposite shoulder
  // and move toward that turn. A push stays on the selected shoulder.
  const side = Math.abs(bearing) < 2 ? 1 : Math.sign(bearing) * (move === 'push' ? -1 : 1)
  const curve = move === 'push' ? 'in' : 'smooth'
  const reason = {
    truck: '沿连续击杀之间的转向横移，整段扫射留在第一视角。',
    arc: '短弧线交代投掷位置，切回第一视角看出手和后续交火。',
    push: '从肩后推进，开镜或第一枪之前回到第一视角。',
  }[move]
  return {
    move,
    command: 'agy_world_move ' + move + ' ' + frames * 5 + ' ' + side + ' ' + curve + ' 0.9',
    startTick: clip.start,
    frames,
    reason,
  }
}
