import { projectFrag } from './projection.mjs'
import { measureAim } from './aim.mjs'

export const sniper = (h) => ['awp', 'ssg08', 'scar20', 'g3sg1'].includes(h.weapon)
export const clean = (h) => !h.smoke && !h.blind && !h.penetrated
const round = (x) => Math.round(x * 100) / 100

// Never substitute a wall impact behind the victim. A projected endpoint is
// only a reference for a camera move, never a bullet position or hit marker.
export function sightline(events, player, hit) {
  if (!sniper(hit) || !clean(hit) || hit.noScope || hit.tick !== hit.fire) return
  const shot = events.filter((e) => e.tick === hit.tick && e.user_steamid === player)
  const origins = shot.filter((e) => e.event_name === 'fire_bullets')
  const victims = events.filter(
    (e) => e.tick === hit.tick && e.event_name === 'player_death' && e.attacker_steamid === player,
  )
  if (origins.length !== 1 || victims.length !== 1 || victims[0].weapon !== hit.weapon) return
  const [o] = origins,
    [v] = victims
  const a = [o.origin_x, o.origin_y, o.origin_z]
  const target = [v.user_X, v.user_Y, v.user_Z]
  if (![...a, ...target].every(Number.isFinite)) return
  const near = ([x, y, z]) =>
    Math.hypot(x - target[0], y - target[1]) <= 32 && z >= target[2] - 5 && z <= target[2] + 82
  const points = shot.filter((e) => e.event_name === 'bullet_impact').map((e) => [e.x, e.y, e.z])
  let b, evidence
  if (points.length) {
    if (points.length !== 1 || !points[0].every(Number.isFinite) || !near(points[0])) return
    b = points[0]
    evidence = 'nearby-impact'
  } else {
    if (![o.angles_x, o.angles_y].every(Number.isFinite)) return
    const yaw = (o.angles_y * Math.PI) / 180
    const r = Math.hypot(target[0] - a[0], target[1] - a[1])
    b = [
      a[0] + r * Math.cos(yaw),
      a[1] + r * Math.sin(yaw),
      a[2] - r * Math.tan((o.angles_x * Math.PI) / 180),
    ]
    if (!near(b)) return
    evidence = 'estimated-aim'
  }
  const horizontal = Math.hypot(a[0] - b[0], a[1] - b[1])
  const length = Math.hypot(horizontal, b[2] - a[2])
  if (
    length < 192 ||
    length > 8192 ||
    horizontal < length / 2 ||
    ![...a, ...b].every((x) => Math.abs(x) < 1e7)
  )
    return
  return {
    evidence,
    tick: hit.tick,
    hitgroup: v.hitgroup,
    command: ['agy_world_line', 150, ...a.map(round), ...b.map(round), 1].join(' '),
  }
}

export function annotate(plays, events, player, rows, views = []) {
  for (const play of plays) {
    for (const h of play.hits) {
      if (!h.fired || !clean(h) || ['hegrenade', 'inferno', 'world'].includes(h.weapon)) continue
      h.aim = measureAim(rows, h.fire)
      h.line = sightline(events, player, h)
      const deaths = events.filter(
        (e) => e.event_name === 'player_death' && e.attacker_steamid === player && e.tick === h.tick,
      )
      if (deaths.length === 1 && deaths[0].user_user_id + 1 === h.victimSlot) {
        const track = projectFrag(views, deaths[0])
        if (track) h.projection = track
      }
    }
  }
  return plays
}
