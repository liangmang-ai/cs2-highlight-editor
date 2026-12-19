import { annotate } from '../scripts/shots.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { findPlays, assemble } from '../scripts/plan.mjs'
import { direct, conform } from '../scripts/director.mjs'

const me = '76561198000000000'
const event = (event_name, tick, fields) => ({ event_name, tick, user_steamid: me, ...fields })
const live = (tick, round = 1) => event('round_freeze_end', tick, { total_rounds_played: round - 1 })
const end = (tick) => event('round_end', tick, { winner: 3 })

// A CT shooter and distinct T victims, looking directly at one another.
// Keeping both the gun event and the death lets us test the actual pre-roll.
function frag(tick, victim, weapon = 'm4a1', fields = {}) {
  const yaw = fields.attacker_yaw ?? 0
  return [
    event('weapon_fire', tick, { weapon: 'weapon_' + weapon }),
    event('player_death', tick, {
      user_steamid: 'enemy' + victim,
      user_user_id: victim,
      user_team_num: 2,
      attacker_steamid: me,
      attacker_user_id: 1,
      attacker_team_num: 3,
      attacker_X: 0,
      attacker_Y: 0,
      attacker_yaw: yaw,
      user_X: 500 * Math.cos((yaw * Math.PI) / 180),
      user_Y: 500 * Math.sin((yaw * Math.PI) / 180),
      user_yaw: yaw + 180,
      weapon,
      ...fields,
    }),
  ]
}

function auto(events, { roster = [], seconds = 45, secondMap, rows = [] } = {}) {
  const sources = [{ map: 'de_mirage' }]
  const parse = (data, source) => findPlays(data, roster, me, 'auto').map((p) => ({ ...p, source }))
  const plays = parse(events, 0)
  if (secondMap) {
    sources.push({ map: 'de_dust2' })
    plays.push(...parse(secondMap, 1))
  }
  annotate(plays, events, me, rows)
  return direct({ ...assemble(plays, seconds, 'auto'), sources }, seconds)
}

const transfer = [
  live(100),
  ...frag(300, 5, 'm4a1', { headshot: true }),
  ...frag(344, 6, 'm4a1', { attacker_yaw: 24 }),
  end(800),
]

test('auto preserves a fast transfer and ends its only alternate take before firing', () => {
  const plan = auto(transfer)
  const cut = conform(plan)
  assert.equal(cut.clips.length, 1)
  const [clip] = cut.clips
  assert.equal(clip.treatment, 'burst')
  assert.deepEqual(clip.impacts, [75, 116])
  assert.equal(cut.dropFrame, 75)
  assert.equal(clip.camera.move, 'truck')
  assert.ok(clip.camera.frames + 20 <= clip.impacts[0])
  assert.equal(plan.slowCandidate, undefined)
  assert.deepEqual(
    clip.segments.map((s) => s.speed),
    [1],
  )
})

test('a clutch closer protects the last teammate, defuse and win, with the beat on the last frag', () => {
  const roster = [me, 'enemy5', 'enemy6'].map((steamid) => ({
    steamid,
    team_num: steamid === me ? 3 : 2,
    is_alive: true,
    tick: 2499,
  }))
  const plan = auto(
    [
      ...transfer,
      live(2000, 2),
      event('player_death', 2300, {
        user_steamid: 'mate',
        user_team_num: 3,
        attacker_steamid: 'enemy5',
        attacker_team_num: 2,
      }),
      event('bomb_planted', 2360, { user_steamid: 'enemy6' }),
      ...frag(2500, 5),
      event('weapon_reload', 2580),
      ...frag(2760, 6),
      event('bomb_begindefuse', 2850),
      event('bomb_defused', 3170),
      end(3170),
    ],
    { roster },
  )
  const cut = conform(plan)
  const closer = cut.clips.at(-1)
  assert.deepEqual(
    cut.clips.map((c) => c.treatment),
    ['burst', 'clutch'],
  )
  assert.equal(plan.selected.at(-1).clutch, 2)
  assert.ok(closer.start < 2300 && closer.end > 3170)
  assert.equal(closer.camera, undefined)
  assert.equal(closer.dissolve, 0)
  assert.deepEqual(
    closer.segments.map((s) => s.speed),
    [1],
  )
  assert.equal(cut.dropFrame, closer.impacts.at(-1))
})

const flick = (tick) =>
  Array.from({ length: 19 }, (_, i) => ({
    tick: tick + i - 18,
    pitch: 0,
    yaw: Math.min(0, (i - 17) * 6 + Math.max(0, 11 - i) * 6),
  }))
test('two rapid aim candidates earn only one opposing POV, with the same source impact and no blend', () => {
  const plan = auto(
    [
      ...transfer,
      live(2000, 2),
      ...frag(2400, 5, 'deagle', { headshot: true }),
      end(2600),
      live(4000, 3),
      ...frag(4420, 6, 'ak47', { headshot: true }),
      end(4600),
    ],
    { rows: [...flick(2400), ...flick(4420)] },
  )
  const cut = conform(plan)
  assert.equal(cut.clips.filter((c) => c.replay).length, 1)
  const [pov, reverse] = cut.clips.filter((c) => c.treatment === 'reverse')
  assert.equal(reverse.replay, true)
  assert.equal(reverse.start, pov.start)
  assert.notEqual(reverse.slot, pov.slot)
  assert.equal(reverse.impacts[0] - reverse.at, pov.impacts[0] - pov.at)
  assert.equal(cut.clips.flatMap((c) => (c.replay ? [] : c.impacts)).length, 3)
  assert.ok(cut.clips.every((c) => !c.dissolve && !c.camera))
  assert.equal(plan.slowCandidate, undefined)
})

test('auto shortens only an uneventful gap, preserving reload, utility, and bomb actions', () => {
  const gap = (...extras) => auto([live(100), ...frag(300, 5), ...extras, ...frag(620, 6), end(850)])
  const quiet = gap()
  const cut = conform(quiet)
  assert.equal(cut.clips[0].treatment, 'sequence')
  assert.deepEqual(
    cut.clips[0].segments.map((s) => s.speed),
    [1, 1.2, 1],
  )
  assert.equal(cut.frames, quiet.frames - 30)
  assert.deepEqual(cut.clips[0].impacts, [75, 345])
  for (const action of [
    event('weapon_reload', 430),
    event('weapon_fire', 430, { weapon: 'weapon_flashbang' }),
    event('bomb_planted', 430, { user_steamid: 'enemy6' }),
  ]) {
    const busy = gap(action)
    assert.equal(conform(busy).frames, busy.frames)
  }
})

test('auto dissolves between different maps or weapons, never inside the same round', () => {
  const second = (weapon) => [
    live(2000, 2),
    ...frag(2300, 5, weapon),
    ...frag(2360, 6, weapon),
    end(2800),
  ]
  const change = auto([...transfer, ...second('ak47')])
  const mapChange = auto(transfer, { secondMap: transfer })
  for (const plan of [change, mapChange]) {
    const cut = conform(plan)
    assert.deepEqual(
      cut.clips.map((c) => c.dissolve),
      [0, 8],
    )
    assert.equal(cut.frames, plan.frames - 8)
    assert.equal(cut.clips[1].impacts[0], plan.clips[1].impacts[0] - 8)
  }
  const same = auto([...transfer, ...second('m4a1')])
  const split = auto([live(100), ...frag(300, 5), ...frag(960, 6, 'ak47'), end(1200)])
  for (const plan of [same, split])
    assert.deepEqual(
      conform(plan).clips.map((c) => c.dissolve),
      [0, 0],
    )
})

test('a clean scoped shot earns slow motion only with a positive assessment and enough budget', () => {
  const shot = (fields = {}) => [
    live(100),
    event('weapon_zoom', 262),
    ...frag(300, 5, 'awp', fields),
    end(600),
  ]
  const plan = auto(shot())
  assert.equal(plan.clips[0].treatment, 'scope')
  assert.equal(plan.slowCandidate.at, 75)
  assert.equal(conform(plan).frames, plan.frames)
  const veto = conform(plan, undefined, () => ({ ok: false, reason: 'flash' }))
  assert.equal(veto.frames, plan.frames)
  const approved = conform(plan, undefined, () => ({ ok: true }))
  assert.equal(approved.clips[0].focus.at, approved.dropFrame)
  assert.equal(approved.frames, plan.frames + 16)
  assert.equal(approved.dropFrame, plan.dropFrame + 8)
  assert.deepEqual(
    approved.clips[0].segments.map((s) => s.speed),
    [1, 0.75, 0.5, 0.75, 1],
  )
  assert.equal(approved.dropFrame, approved.clips[0].impacts[0])
  assert.equal(
    conform(plan, {}, () => assert.fail('custom edits should bypass automatic slow motion')).frames,
    plan.frames,
  )
  assert.equal(auto(shot(), { seconds: 2.3 }).slowCandidate, undefined)
  for (const flag of [{ attackerblind: true }, { penetrated: 1 }, { thrusmoke: true }]) {
    assert.equal(auto(shot(flag)).slowCandidate, undefined)
  }
})

test('obscured headshots never get a reverse angle, alternate opener or slow replay', () => {
  for (const flags of [{ attackerblind: true }, { penetrated: 1 }, { thrusmoke: true }]) {
    const plan = auto([live(100), ...frag(300, 5, 'deagle', { headshot: true, ...flags }), end(600)])
    const cut = conform(plan)
    assert.equal(cut.clips.length, 1)
    assert.equal(
      cut.clips[0].treatment,
      flags.thrusmoke ? 'smoke' : flags.penetrated ? 'penetration' : 'blind',
    )
    assert.ok(cut.clips[0].space.gain < 1)
    assert.ok(cut.clips[0].frames >= 190)
    assert.equal(cut.clips[0].camera, undefined)
    assert.equal(plan.slowCandidate, undefined)
  }
})

test('a grenade in flight keeps the real throw and rifle follow-up in the same unretimed take', () => {
  const [, grenadeDeath] = frag(414, 6, 'hegrenade')
  const plan = auto([
    live(100),
    event('weapon_fire', 300, { weapon: 'weapon_hegrenade' }),
    ...frag(382, 5, 'ak47', { headshot: true }),
    event('hegrenade_detonate', 414),
    grenadeDeath,
    end(730),
  ])
  const cut = conform(plan)
  assert.equal(cut.clips.length, 1)
  const [take] = cut.clips
  assert.equal(take.treatment, 'utility')
  assert.equal(plan.selected[0].hits[1].fire, 300)
  // Source order is throw -> rifle -> explosion, even though the rifle killed first.
  assert.equal(take.start, Math.min(...plan.selected[0].hits.map((hit) => hit.start)))
  assert.ok(take.start < 300 && take.end > 414)
  assert.deepEqual(
    take.segments.map((s) => s.speed),
    [1],
  )
  assert.equal(take.camera.move, 'arc')
  assert.equal(plan.slowCandidate, undefined)
})

test('ordinary headshots do not trigger replay, a fast non-headshot does, continuous spray stays real time', () => {
  const single = (fields, rows) => auto([live(100), ...frag(300, 5, 'ak47', fields), end(500)], { rows })
  assert.equal(single({ headshot: true }, []).clips.length, 1)
  assert.equal(
    single(
      { headshot: true },
      flick(300).map((r) => ({ ...r, yaw: 0 })),
    ).clips.length,
    1,
  )
  assert.equal(single({}, flick(300)).clips[1].replay, true)
  assert.equal(single({ thrusmoke: true }, flick(300)).clips.length, 1)
  const spray = auto(transfer, { rows: flick(300) })
  assert.equal(spray.clips.length, 1)
  assert.equal(spray.clips[0].treatment, 'burst')
  assert.equal(spray.slowCandidate, undefined)
})
test('fast aim on a separate engagement in a multi-kill round replays just that shot', () => {
  const plan = auto([live(100), ...frag(300, 5), ...frag(1800, 6), end(2100)], { rows: flick(1800) })
  assert.deepEqual(
    plan.clips.map((c) => c.treatment),
    ['duel', 'reverse', 'reverse'],
  )
  assert.equal(plan.clips[2].slot, 7)
  assert.equal(plan.clips[1].start, plan.clips[2].start)
  assert.equal(plan.selected[0].hits.length, 2)
})
test('one automatic reel mixes a continuous transfer, a fast turn replay and one independent sniper detail', () => {
  const plan = auto(
    [
      ...transfer,
      live(2000, 2),
      ...frag(2400, 5, 'deagle'),
      end(2800),
      live(4000, 3),
      ...frag(4400, 5, 'awp'),
      end(4800),
      live(6000, 4),
      ...frag(6400, 5, 'awp'),
      end(6800),
      live(8000, 5),
      ...frag(8400, 5, 'glock', { headshot: true }),
      end(8800),
    ],
    { rows: flick(2400) },
  )
  const edited = conform(plan, undefined, () => ({ ok: true }))
  assert.deepEqual(edited.clips.map((c) => c.treatment).sort(), ['burst', 'reverse', 'reverse', 'scope'])
  assert.equal(edited.clips.flatMap((c) => (c.replay ? [] : c.impacts)).length, 4)
  for (const c of edited.clips) {
    if (c.treatment === 'scope') {
      assert.equal(c.focus.zoom, 1.12)
      assert.equal(c.frames, c.sourceFrames + 16)
    } else {
      assert.equal(c.frames, c.sourceFrames)
      assert.equal(c.focus, undefined)
    }
  }
})
