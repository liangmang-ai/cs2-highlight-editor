import assert from 'node:assert/strict'
import test from 'node:test'
import { projectionFields, projectFrag } from '../scripts/projection.mjs'

const eye = 'CCSPlayerPawn.m_vecZ'
const zoom = 'CCSPlayerPawn.CCSPlayer_CameraServices.m_iFOV'
const initial = 'CCSPlayerPawn.CCSPlayer_CameraServices.m_iFOVStart'
const death = {
  event_name: 'player_death',
  tick: 100,
  attacker_steamid: 'shooter',
  user_steamid: 'opponent',
}
const scoped = { is_scoped: true, [zoom]: 40, [initial]: 40 }

function rows(view = {}, target = {}) {
  return Array.from({ length: 18 }, (_, i) => {
    const basic = { tick: i + 82, Y: 0, Z: 0, [eye]: 64, is_alive: true }
    return [
      {
        ...basic,
        steamid: 'shooter',
        yaw: 0,
        pitch: 0,
        X: 0,
        [zoom]: 0,
        [initial]: 90,
        is_scoped: false,
        ...view,
      },
      { ...basic, steamid: 'opponent', X: 400, ...target },
    ]
  }).flat()
}
const end = (view, target, aspect) => projectFrag(rows(view, target), death, aspect).samples.at(-1)

test('only pre-death samples from the pair survive and positions have no IDs', () => {
  const positions = rows()
  positions.push({ steamid: 'observer', tick: 98 }, { steamid: 'opponent', tick: 100, is_alive: false })
  const data = projectFrag(positions.reverse(), death)
  assert.equal(data.startTick, 82)
  assert.equal(data.endTick, 99)
  assert.equal(data.samples.length, 18)
  assert.equal(data.fov, 90)
  assert.deepEqual(data.samples[0], {
    tick: 82,
    head: { x: 0.5, y: 0.5 },
    body: { x: 0.5, y: 0.53556 },
    offset: 0,
  })
  assert.doesNotMatch(JSON.stringify(data), /steamid|shooter|opponent/)
  assert.equal(positions[0].tick, 100)
})

test('yaw, pitch and varying eye heights move the projected region independently', () => {
  assert.ok(end({}, { Y: 20 }).head.x < 0.5)
  assert.ok(end({ yaw: 10 }).head.x > 0.5)
  assert.ok(end({ yaw: 179 }, { X: -400 }).head.x < 0.5)
  assert.ok(end({ yaw: -179 }, { X: -400 }).head.x > 0.5)
  assert.ok(end({ pitch: 15 }).head.y < 0.5)
  assert.deepEqual(end({ pitch: -15 }), end({ pitch: 345 }))
  assert.deepEqual(end({ pitch: -45 }, { Z: 400 }).head, { x: 0.5, y: 0.5 })
  assert.ok(end({}, { [eye]: 46 }).head.y > 0.5)
  assert.ok(end({ [eye]: 46 }).head.y < 0.5)
  assert.equal(end({ [eye]: 46 }).offset, 0)
})

test('source aspect scales horizontal positions only, FOV scales both, and there is no edge clamp', () => {
  const wide = end({}, { Y: -200 })
  const narrow = end({}, { Y: -200 }, 4 / 3)
  assert.equal(wide.head.x, 0.6875)
  assert.equal(narrow.head.x, 0.75)
  assert.equal(narrow.body.y, wide.body.y)
  assert.equal(wide.offset, narrow.offset)
  const scope = end(scoped, { Y: -200 })
  assert.ok(scope.head.x > 1)
  assert.ok(scope.body.y > wide.body.y)
})

test('geometry follows a moving view or moving victim without optical flow', () => {
  const positions = rows()
  for (const r of positions) {
    if (r.steamid === 'opponent') r.Y = (99 - r.tick) * 2
    else r.yaw = r.tick - 99
  }
  const { samples } = projectFrag(positions, death)
  assert.ok(samples.every((s, i) => !i || s.offset < samples[i - 1].offset))
  assert.equal(samples.at(-1).offset, 0)
})

test('stop at zoom transitions and gaps, never fill missing or duplicate ticks', () => {
  const positions = rows()
  for (const r of positions) if (r.steamid === 'shooter' && r.tick >= 91) Object.assign(r, scoped)
  positions.find((r) => r.tick === 91 && r.steamid === 'shooter')[initial] = 90
  const track = projectFrag(positions, death)
  assert.equal(track.startTick, 92)
  assert.equal(track.fov, 40)
  assert.equal(track.samples.length, 8)
  assert.equal(
    projectFrag(
      positions.filter((r) => r.tick !== 94),
      death,
    ),
    null,
  )
  assert.equal(projectFrag([...positions, positions.at(-1)], death), null)
  assert.equal(projectFrag(positions.slice(0, -1), death), null)
})

test('single tick camera cuts and teleports are not continuous motion, yaw wraps are', () => {
  for (const [index, change] of [
    [-4, { yaw: 50 }],
    [-4, { X: 50 }],
    [-3, { Y: 50 }],
  ]) {
    const positions = rows()
    Object.assign(positions.at(index), change)
    assert.equal(projectFrag(positions, death), null)
  }
  const seam = rows({ yaw: 179 }, { X: -400 })
  seam.at(-2).yaw = -179
  assert.equal(projectFrag(seam, death).samples.length, 18)
})

test('insufficient evidence, corrupted angles, dead or behind-camera victims yield no projection', () => {
  for (const view of [
    { yaw: null },
    { pitch: 92 },
    { is_alive: false },
    { [eye]: undefined },
    { [initial]: null },
    { [zoom]: undefined, fov: 90 },
    { [zoom]: 15 },
    { [zoom]: 90, is_scoped: true },
  ])
    assert.equal(projectFrag(rows(view), death), null)
  for (const target of [
    { is_alive: false },
    { X: -1 },
    { X: 1 },
    { Z: null },
    { Z: Infinity },
    { [eye]: 0 },
  ])
    assert.equal(projectFrag(rows({}, target), death), null)
  assert.equal(projectFrag(rows(), { ...death, user_steamid: 'shooter' }), null)
  assert.equal(projectFrag(rows(), { ...death, event_name: 'weapon_fire' }), null)
  assert.equal(projectFrag(rows(), death, 0), null)
})

// Optional integration check on a locally supplied demo, no asset bundled.
test(
  'a supplied demo exposes matching pre-frag camera and victim rows',
  {
    skip: !process.env.CS2_TEST_DEMO,
  },
  async () => {
    const { default: parser } = await import('@laihoe/demoparser2')
    const file = process.env.CS2_TEST_DEMO
    const deaths = parser
      .parseEvents(file, ['player_death'])
      .filter((k) => k.tick > 18 && k.attacker_steamid && k.user_steamid)
      .slice(0, 100)
    assert.ok(deaths.length)
    const ticks = [
      ...new Set(deaths.flatMap((k) => Array.from({ length: 18 }, (_, i) => k.tick - 18 + i))),
    ].sort((a, b) => a - b)
    const samples = parser.parseTicks(file, projectionFields, ticks)
    const tracks = deaths.map((k) => projectFrag(samples, k)).filter(Boolean)
    assert.ok(tracks.some((t) => t.samples.at(-1).offset < 0.1))
    assert.ok(tracks.every((t) => t.samples.every((s) => Number.isFinite(s.offset))))
  },
)
