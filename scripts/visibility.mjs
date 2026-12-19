import { width as w, height as h, center, readWindow } from './frames.mjs'
import { sceneFlow } from './motion.mjs'

const round = (value) => +value.toFixed(4)
const median = (items) => items.toSorted((a, b) => a - b)[Math.floor(items.length / 2)]

// Test for a bright aperture with a dark ring in multiple directions.
// A letterbox, dark sky or a black title card alone is insufficient.
export function optics(frame) {
  let dark = 0,
    clear = 0,
    sum = 0,
    edges = 0
  const ring = []
  for (let i = 0; i < 32; i++) {
    const angle = ((i + 0.5) * Math.PI) / 16
    const pixel = (r) =>
      frame[
        Math.round(h * (0.5 + r * Math.sin(angle))) * w + Math.round(w / 2 + h * r * Math.cos(angle))
      ]
    const outer = pixel(0.49)
    ring.push(outer)
    if (outer < 27) dark++
    if (pixel(0.32) > Math.max(38, outer + 25)) clear++
  }
  for (let y = 45; y < 135; y++)
    for (let i = y * w + 80; i < y * w + 240; i++) {
      sum += frame[i]
      edges += Math.abs(frame[i] - frame[i + 1]) + Math.abs(frame[i] - frame[i + w])
    }
  // A flash can lift the matte from black to a flat dark grey.
  const matte = median(ring)
  const uniform = matte < 75 && ring.filter((p) => Math.abs(p - matte) < 6).length >= 26
  return {
    scope: (dark >= 25 || uniform) && clear >= 19,
    luma: round(sum / 14400),
    texture: round(edges / 28800),
  }
}

function change(a, b) {
  let delta = 0
  for (let y = 45; y < 135; y++)
    for (let i = y * w + 80; i < y * w + 240; i++) delta += Math.abs(a[i] - b[i])
  return round(delta / 14400)
}

export function movement(frames) {
  return frames.slice(1).map((frame, i) => {
    const { dx, dy, confidence, cut } = sceneFlow(frames[i], frame, w, h)
    return {
      dx: round(dx),
      dy: round(dy),
      confidence: round(confidence),
      cut,
      change: change(frames[i], frame),
    }
  })
}

export function pictureRisk(opticsTrack, flow) {
  const observed = opticsTrack.slice(0, center).filter((f) => f.scope).length
  if (opticsTrack.some((f) => f.luma > 228)) return 'flash'
  if (opticsTrack.some((f) => f.luma < 20)) return 'black'
  if (
    median(opticsTrack.slice(-3).map((f) => f.texture)) <
    0.35 * median(opticsTrack.slice(0, 3).map((f) => f.texture))
  )
    return 'possible-cover'
  if (opticsTrack.some((f) => f.texture < 1.15)) return 'low-texture'
  if (flow.slice(-4).every((f) => f.change < 0.45)) return 'frozen'
  // An AWP naturally leaves the scope at the shot. Permit one such exit
  // only around impact. Never exempt cuts before a steady lock or later.
  const release =
    observed >= 5 &&
    !opticsTrack[center + 1].scope &&
    opticsTrack.slice(center + 1).every((f) => !f.scope)
  const discontinuity = flow.some((f, i) => {
    if (release && [center - 1, center].includes(i) && opticsTrack[i].scope && !opticsTrack[i + 1].scope)
      return false
    return f.cut || (f.change > 48 && f.confidence < 0.5)
  })
  if (discontinuity) return 'scene-change'
}

// Retain the old stand-alone screen check for callers without demo rows.
// A pass here alone never authorizes a change of speed or crop.
export function inspectSlow(path, seconds) {
  const { frames, error } = readWindow(path, seconds)
  if (error) return { ok: false, reason: error }
  const track = frames.map(optics)
  const flow = movement(frames)
  const reason = pictureRisk(track, flow) ?? 'pass'
  return {
    ok: reason === 'pass',
    reason,
    minLuma: Math.min(...track.map((f) => f.luma)),
    maxLuma: Math.max(...track.map((f) => f.luma)),
    minTexture: Math.min(...track.map((f) => f.texture)),
    maxChange: Math.max(...flow.map((f) => f.change)),
  }
}
