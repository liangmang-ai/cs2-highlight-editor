import { width as w, height as h, center, rate, readWindow } from './frames.mjs'
import { optics, movement, pictureRisk } from './visibility.mjs'

const round = (value) => +value.toFixed(4)
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const median = (items) => items.toSorted((a, b) => a - b)[Math.floor(items.length / 2)]
const aspect = w / h

// An approximate silhouette must contrast with BOTH flanks above and below
// the projected sternum. Ignore the reticle, especially the scope's black lines.
// This is a veto for washed-out / featureless patches, not a person classifier.
function relief(frame, x, y, height) {
  const radius = Math.max(2, Math.round(height * h * 0.125))
  const cx = Math.round(x * w)
  function contrastAt(fraction) {
    const cy = Math.round(h * (y + fraction * height))
    if (cy < 0 || cy >= h || Math.abs(cy - h / 2) < 2) return null
    let contrast = 0
    for (let shift = -1; shift <= 1; shift++) {
      const avg = (u) => {
        let total = 0,
          n = 0
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(u + dx - w / 2) < 1) continue
          total += frame[cy * w + u + dx]
          n++
        }
        return total / n
      }
      const middle = avg(cx + shift)
      const left = avg(cx + shift - radius * 2) - middle
      const right = avg(cx + shift + radius * 2) - middle
      const strength = Math.min(Math.abs(left), Math.abs(right))
      if (left * right > 0 && strength > Math.abs(contrast)) contrast = Math.sign(left) * strength
    }
    return contrast
  }
  const sample = (ys) => ys.map(contrastAt).filter((c) => c !== null)
  // A door jamb/reticle can bracket the centre all the way through
  // the frame. Reject a narrow stripe that extends past both ends.
  const outside = sample([-0.35, -0.25, -0.15, 1.13, 1.25, 1.35])
  if ([1, -1].some((sign) => outside.filter((c) => sign * c >= 32).length >= 5)) return 0
  const inside = sample([0.05, 0.18, 0.32, 0.45, 0.58, 0.71])
  return inside.length >= 3 ? round(inside.filter((c) => Math.abs(c) >= 18).length / inside.length) : 0
}

function targets(row) {
  const result = []
  for (const b of row.toSorted((a, b) => b.score - a.score)) {
    if (b.score < 0.55 || b.h < 0.035) continue
    // The same actor can have competing T and CT predictions.
    if (
      result.some(
        (a) =>
          Math.abs(b.x - a.x) < 0.4 * Math.max(a.w, b.w) &&
          Math.abs(b.y - a.y) < 0.35 * Math.max(a.h, b.h),
      )
    )
      continue
    result.push(b)
  }
  return result
}

function trace(frames, projection, people, times) {
  const track = []
  for (let i = 0; i < center; i++) {
    const ticks = Math.round(-times[i] * 64)
    if (ticks <= 0) continue
    const p = projection.samples.at(-ticks)
    if (!p) continue
    const { x, y } = p.head
    const height = (p.body.y - y) * 3.4
    if (
      ![x, y, height, p.offset].every(Number.isFinite) ||
      x < 0.12 ||
      x > 0.88 ||
      y < 0.12 ||
      y + height > 0.95 ||
      height <= 0
    )
      return []
    const point = {
      i,
      x,
      y,
      height: round(height),
      offset: p.offset,
      relief: relief(frames[i], x, y, height),
    }
    if (people) {
      const matches = people[i].filter(
        (b) =>
          Math.abs(b.x - x) <= 0.55 * b.w + 0.012 &&
          Math.abs(b.y - b.h * 0.4 - y) < 0.2 * height + 0.015 &&
          Math.abs(b.y - p.body.y) < 0.55 * b.h + 0.015,
      )
      const box = matches.length === 1 ? matches[0] : null
      point.match = !!box && box.h >= height * 0.68 && box.h <= height * 1.6
      if (box) point.boxHeight = round(box.h)
    }
    track.push(point)
  }
  return track
}

// Any single high-risk finding wins over a promising shot. The visual
// evidence can only narrow the director's shortlist, never add a new kill.
export function evaluate(window, { projection, scope = false, canSlow = true } = {}, fps = 0) {
  if (window.error) return { ok: false, reason: window.error }
  const { frames, boxes } = window
  if (frames?.length !== center * 2 + 1 || frames.some((f) => f.length !== w * h))
    return { ok: false, reason: 'short-window' }
  const opticsTrack = frames.map(optics)
  const flow = movement(frames)
  const people = boxes?.map(targets)
  const times = window.times ?? frames.map((_, i) => (i - center) / rate)
  const track = Array.isArray(projection?.samples) ? trace(frames, projection, people, times) : []
  const before = flow.slice(0, center)
  const known = before.filter((f) => f.confidence >= 0.5 && f.change > 0)
  const speed = known.map((f) => Math.hypot(f.dx * aspect, f.dy))
  const maxStep = Math.max(0, ...speed)
  const observed = opticsTrack.slice(0, center).filter((f) => f.scope).length
  const visual = {
    method: (people ? 'body' : 'contrast') + (projection ? '+projection' : ''),
    scopeFrames: observed,
    sourceFps: window.fps ?? fps,
    sampleMs: times.map((t) => round(t * 1000)),
    optics: opticsTrack,
    reliableSteps: known.length,
    maxStep: round(maxStep),
    flow,
    track,
    ...(people
      ? {
          subjects: people.map((row) =>
            row.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, round(v)]))),
          ),
        }
      : {}),
  }
  const stop = (reason) => ({ ok: false, reason, visual })
  const risk = pictureRisk(opticsTrack, flow)
  if (risk) return stop(risk)
  if (maxStep > 0.095 || speed.reduce((sum, v) => sum + v, 0) > 0.2) return stop('fast-sweep')
  if (people?.slice(0, center + 2).some((row) => row.length > 1)) return stop('competing-subjects')
  if (!projection) return stop('missing-projection')
  if (!Number.isFinite(projection.aspect) || Math.abs(projection.aspect - aspect) > 0.01)
    return stop('aspect-mismatch')
  if (
    !Number.isFinite(projection.fov) ||
    track.length < 3 ||
    track.at(-1).i !== center - 1 ||
    track.at(-3).i !== center - 3
  )
    return stop('short-track')
  if (known.length < 3) return stop('uncertain-motion')
  const zoomed = projection.fov < 90
  if (zoomed !== scope || (scope ? observed < 5 || !opticsTrack[center - 1].scope : observed > 0))
    return stop('scope-mismatch')
  // 24 Hz images cannot resolve a last-moment flick between samples.
  // Check every remaining demo tick, including the final two before death.
  const rays = projection.samples.slice(-16)
  if (rays.some((p) => ![p?.offset, p?.head?.x, p?.head?.y].every(Number.isFinite)))
    return stop('short-track')
  if (track.at(-1).offset > 0.06 || rays.at(-1).offset > 0.06 || rays.some((p) => p.offset > 0.19))
    return stop('off-target')
  const size = median(track.map((p) => p.height))
  if (size < 0.052 || size > 0.36) return stop('subject-size')
  const latest = track.slice(-3)
  if (latest.some((p) => p.relief < 0.33) || (!people && latest.some((p) => p.relief < 0.66)))
    return stop('possible-cover')
  if (people && latest.some((p) => !p.match)) return stop('unconfirmed-body')
  const path = rays
    .slice(1)
    .map((p, i) => Math.hypot((p.head.x - rays[i].head.x) * aspect, p.head.y - rays[i].head.y))
  if (Math.max(...path) > 0.075 || path.reduce((a, b) => a + b, 0) > 0.17) return stop('fast-track')
  // A small, stable subject benefits most. Keep the optical axis fixed in
  // scope. For unscoped shots bias the crop gently to the approach side.
  const slow = canSlow && fps >= 119.88
  const drift = median(track.map((p) => p.x)) - 0.5
  const zoom = scope ? 1.12 : size < 0.14 ? 1.1 : 1.06
  const x = scope ? 0.5 : round(clamp(0.5 + drift * 5, 0.32, 0.68))
  const focus = { zoom, x, y: 0.5, frames: slow ? 40 : 24 }
  // The first unscoped picture may already be a muzzle flash. Bring the
  // peak forward to the last verified scope sample, keeping both endpoints.
  // Inside the central six source frames, half speed doubles that lead.
  if (scope && opticsTrack.slice(center).every((f) => !f.scope))
    focus.lead = clamp(Math.round(-times[center - 1] * 60 * (slow ? 2 : 1)), 1, slow ? 8 : 4)
  if (!Number.isFinite(fps) || fps < 29.97) return stop('low-fps')
  return {
    ok: slow,
    reason: slow ? 'pass' : canSlow ? 'low-fps' : 'duration-limit',
    visual,
    focus,
    quality: round(median(latest.map((p) => p.relief)) + 0.1 * known.length - maxStep),
  }
}

export function inspectShot(recording, candidate, model) {
  const { fps, aspect: ratio, paths } = recording
  if (!candidate.projection && fps < 119.88) return { ok: false, reason: 'low-fps' }
  if (!candidate.projection) return { ok: false, reason: 'missing-projection' }
  if (!Number.isFinite(ratio) || Math.abs(ratio - aspect) > 0.01)
    return { ok: false, reason: 'aspect-mismatch' }
  const window = readWindow(paths[0], candidate.seconds ?? candidate.at / 60, model)
  return evaluate(window, candidate, fps)
}
