// Offline composition guide for a recorded player_death, in the original
// POV frame before any crop. No occlusion, recoil, animation or hitbox model.
const eye = 'CCSPlayerPawn.m_vecZ'
const zoom = 'CCSPlayerPawn.CCSPlayer_CameraServices.m_iFOV'
const startZoom = 'CCSPlayerPawn.CCSPlayer_CameraServices.m_iFOVStart'
export const projectionFields = [
  'yaw',
  'pitch',
  'is_alive',
  'X',
  'Y',
  'Z',
  eye,
  'is_scoped',
  zoom,
  startZoom,
]
const radians = Math.PI / 180
const round = (v) => +v.toFixed(5)

function position(row) {
  return (
    row?.is_alive === true &&
    [row.X, row.Y, row.Z, row[eye]].every(Number.isFinite) &&
    row[eye] >= 36 &&
    row[eye] <= 80
  )
}

function fieldOfView(row) {
  // In the sample demo, unzoomed m_iFOV may be zero with m_iFOVStart=90.
  // The parser's short 'fov' field can be zero even while scoped.
  const angle = row[zoom] === 0 ? 90 : row[zoom]
  const scoped = angle < 90
  if (
    !Number.isFinite(angle) ||
    angle < 5 ||
    angle > 90 ||
    row[startZoom] !== angle ||
    row.is_scoped !== scoped
  )
    return null
  return angle
}

// Conservative discontinuity limits for adjacent 64 Hz demo samples.
function jump(a, b) {
  return Math.hypot(a.X - b.X, a.Y - b.Y, a.Z - b.Z) > 32
}

function cut(a, b) {
  const delta = (angle) => ((angle + 900) % 360) - 180
  return Math.hypot(delta(a.yaw - b.yaw), delta(a.pitch - b.pitch)) > 45
}

// The central line from eye level to mid-torso is an approximate attention
// region. Measure its closest distance to frame centre in frame heights.
function offset(head, body, aspect) {
  const x = (head.x - 0.5) * aspect,
    y = head.y - 0.5
  const dx = (body.x - head.x) * aspect,
    dy = body.y - head.y
  const length2 = dx * dx + dy * dy
  const t = length2 ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length2)) : 0
  return round(Math.hypot(x + t * dx, y + t * dy))
}

function sample(view, target, fov, aspect) {
  const { yaw, pitch, tick } = view
  if (![yaw, pitch].every(Number.isFinite) || Math.abs(yaw) > 360 || Math.abs(pitch) > 360) return null
  const p = ((pitch + 540) % 360) - 180
  if (Math.abs(p) > 90) return null
  const dx = target.X - view.X,
    dy = target.Y - view.Y
  const forward = dx * Math.cos(yaw * radians) + dy * Math.sin(yaw * radians)
  const right = dx * Math.sin(yaw * radians) - dy * Math.cos(yaw * radians)
  const cos = Math.cos(p * radians),
    sin = Math.sin(p * radians)
  // Approximate using the Source SDK's 4:3 horizontal FOV convention.
  // https://github.com/ValveSoftware/source-sdk-2013/blob/master/src/game/client/view.cpp#L768
  const focal = 4 / 3 / (2 * Math.tan((fov * radians) / 2))
  function project(height) {
    const dz = target.Z + height - (view.Z + view[eye])
    const depth = forward * cos - dz * sin
    if (!Number.isFinite(depth) || depth <= 32) return null
    const up = forward * sin + dz * cos
    const x = 0.5 + (focal * right) / (aspect * depth)
    const y = 0.5 - (focal * up) / depth
    // Don't clamp out-of-frame samples to the edges.
    return Number.isFinite(x) && Number.isFinite(y) ? { x: round(x), y: round(y) } : null
  }
  const head = project(target[eye])
  const body = project((target[eye] * 2) / 3)
  if (!head || !body) return null
  return { tick, head, body, offset: offset(head, body, aspect) }
}

// Pass both players' parseTicks rows from [death.tick-18, death.tick).
// Never bridge a missing tick, a death, a camera switch or a zoom change.
// No player identifiers or world coordinates are retained in the result.
export function projectFrag(rows, death, aspect = 16 / 9) {
  const { tick, attacker_steamid: shooter, user_steamid: victim } = death ?? {}
  if (
    !Array.isArray(rows) ||
    death?.event_name !== 'player_death' ||
    !Number.isSafeInteger(tick) ||
    tick < 18 ||
    !shooter ||
    !victim ||
    shooter === victim ||
    shooter === '0' ||
    victim === '0' ||
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    aspect > 4
  )
    return null
  const views = new Map(),
    targets = new Map()
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.tick) || row.tick < tick - 18 || row.tick >= tick) continue
    const track = row.steamid === shooter ? views : row.steamid === victim ? targets : null
    if (!track) continue
    if (track.has(row.tick)) return null
    track.set(row.tick, row)
  }
  const samples = []
  let fov
  for (let t = tick - 1; t >= tick - 18; t--) {
    const view = views.get(t),
      target = targets.get(t)
    if (!position(view) || !position(target)) break
    if (samples.length) {
      const next = views.get(t + 1)
      if (jump(view, next) || jump(target, targets.get(t + 1)) || cut(view, next)) break
    }
    const angle = fieldOfView(view)
    if (!angle || (fov && angle !== fov)) break
    fov = angle
    const point = sample(view, target, fov, aspect)
    if (!point) break
    samples.push(point)
  }
  if (samples.length < 6) return null
  samples.reverse()
  return { startTick: samples[0].tick, endTick: tick - 1, aspect, fov, samples }
}
