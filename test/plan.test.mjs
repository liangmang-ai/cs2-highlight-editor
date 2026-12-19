import assert from 'node:assert/strict'
import test from 'node:test'
import { findPlays, assemble } from '../scripts/plan.mjs'
import { configs } from '../scripts/record.mjs'

const me = '76561198000000000'
const event = (event_name, tick, props = {}) => ({ event_name, tick, user_steamid: me, ...props })
const kill = (tick, props) =>
  event('player_death', tick, {
    attacker_steamid: me,
    attacker_user_id: 0,
    attacker_team_num: 2,
    user_team_num: 3,
    user_steamid: 'enemy' + tick,
    weapon: 'ak47',
    ...props,
  })
const start = event('round_freeze_end', 100, { total_rounds_played: 0 })
const end = (tick, winner = 2) => event('round_end', tick, { winner })
const rows = (tick, n) =>
  [me, ...Array.from({ length: n }, (_, i) => String(i))].map((steamid, i) => ({
    steamid,
    team_num: i ? 3 : 2,
    is_alive: true,
    tick: tick - 1,
  }))
const plays = (events, snapshots = [], mode) => findPlays([start, ...events], snapshots, me, mode)

test('ignore warmup, teammates, self, incomplete and post-round kills, keep same-tick winner', () => {
  const [p] = plays([
    kill(111, { is_warmup_period: true }),
    kill(112, { user_team_num: 2 }),
    end(300),
    kill(300),
    kill(315),
    event('round_freeze_end', 400),
    kill(450),
  ])
  assert.deepEqual(
    p.hits.map((h) => h.tick),
    [300],
  )
  assert.equal(p.slot, 1)
  assert.deepEqual(plays([kill(123, { user_steamid: me }), end(300)]), [])
})
test('a blind spray and HE into AWP keep first bullet, throw and scope without internal cuts', () => {
  const [p] = plays([
    event('weapon_fire', 410, { weapon: 'weapon_ak47' }),
    event('weapon_fire', 430, { weapon: 'weapon_ak47' }),
    kill(430),
    event('weapon_fire', 470, { weapon: 'weapon_hegrenade' }),
    event('weapon_zoom', 490),
    kill(515, { weapon: 'awp' }),
    kill(588, { weapon: 'hegrenade' }),
    end(600),
  ])
  assert.equal(p.hits[0].fire, 410)
  assert.equal(p.hits[2].fire, 470)
  assert.equal(p.spans.length, 1)
  assert.equal(p.spans[0].start, 330)
  assert.equal(p.rapid, 2)
})
test('early double scope retained, angle wrap is front-facing', () => {
  const [p] = plays([
    event('weapon_zoom', 300),
    event('weapon_zoom', 405),
    kill(445, { weapon: 'awp', user_X: 0, user_Y: 0, user_yaw: -179, attacker_X: -10, attacker_Y: 0.1 }),
    end(500),
  ])
  assert.ok(p.spans[0].start < 300)
  assert.ok(p.hits[0].front)
})
test('1v5 short keeps all five impacts, win banner and final music cue', () => {
  const kills = [500, 557, 620, 681, 743].map((t) => kill(t))
  const p = assemble(plays([...kills, end(743)], rows(500, 5), 'clutch'), 11, 'clutch')
  assert.equal(p.selected[0].clutch, 5)
  assert.equal(p.clips.length, 1)
  assert.equal(p.clips[0].impacts.length, 5)
  assert.equal(p.dropFrame, p.clips[0].impacts.at(-1))
  assert.ok(p.frames - p.dropFrame > 90)
})
test('an ace with a live teammate or a lost round is not a converted clutch', () => {
  const kills = [500, 557, 620, 681, 743].map((t) => kill(t))
  const pair = [...rows(500, 5), { steamid: 'mate', tick: 499, is_alive: true, team_num: 2 }]
  for (const [snapshots, winner] of [
    [pair, 2],
    [rows(500, 5), 3],
    [[], 2],
  ]) {
    assert.throws(
      () => assemble(plays([...kills, end(750, winner)], snapshots, 'clutch'), 75, 'clutch'),
      /No complete/,
    )
  }
})
test('clutch retains loss, reload, plant and actual defuse while dropping earlier unrelated kill', () => {
  const data = plays(
    [
      kill(200),
      kill(1300, { user_team_num: 2, attacker_steamid: 'other' }),
      kill(1400),
      event('weapon_reload', 1560),
      event('bomb_planted', 1900, { user_steamid: 'other' }),
      kill(2320),
      event('bomb_begindefuse', 3100),
      event('bomb_defused', 3420),
      end(3420),
    ],
    rows(1400, 2),
    'clutch',
  )
  const cut = assemble(data, 75, 'clutch')
  assert.equal(cut.selected[0].hits.length, 2)
  assert.ok(cut.clips[0].start > 200 && cut.clips[0].start <= 1300)
  assert.ok(cut.clips[0].end > 2320)
  assert.ok(cut.clips.at(-1).end > 3420)
  assert.ok(cut.clips.at(-1).start <= 3100)
  assert.ok(Number.isInteger(cut.dropFrame))
})
test('burst extracts only one rapid chain, respects budget and keeps real frame offsets', () => {
  const data = plays([kill(300), kill(1800), kill(1850), kill(1860), end(2200)])
  const p = assemble(data, 5, 'burst')
  assert.equal(p.clips.length, 1)
  assert.deepEqual(p.clips[0].impacts, [75, 122, 131])
  assert.equal(p.selected[0].hits.length, 3)
  assert.throws(() => assemble(data, 2, 'burst'), /No complete/)
})
test('montage reserves top payoff and opens on clearer contact, no 1K filler', () => {
  const make = (round, props, count = 2) => ({
    ...plays([...Array.from({ length: count }, (_, i) => kill(500 + i * 60, props)), end(950)])[0],
    round,
  })
  const p = assemble([make(1, { thrusmoke: true }), make(2, {}), make(3, {}, 4), make(4, {}, 1)], 45)
  assert.deepEqual(
    p.selected.map((o) => o.round),
    [2, 1, 3],
  )
  assert.equal(p.clips[2].at, p.clips[0].frames + p.clips[1].frames)
  assert.ok(p.frames <= 45 * 60)
})
test('record in chronological order, separate timed commands, no accidental overwrites or shell text', () => {
  const clips = [
    { id: 'p1_1', start: 700, end: 850, slot: 2 },
    { id: 'p2_1', start: 100, end: 300, slot: 4 },
  ]
  const files = configs('job', 'demo folder', clips)
  assert.equal(clips[0].start, 700)
  assert.ok(files['job.cfg'].indexOf('100 exec') < files['job.cfg'].indexOf('700 exec'))
  for (const stage of ['prep', 'start'])
    assert.match(files['job_p2_1_' + stage + '.cfg'], /spec_player 4\nspec_mode 2/)
  assert.ok(!Object.values(files).join('').includes(';'))
  assert.throws(() => configs('job', 'bad";quit', clips))
  assert.throws(() => configs('job', 'out', [...clips, clips[0]]))
})
test('reverse replays the same tick exactly once with a separate, verified victim slot', () => {
  const info = { user_user_id: 5, user_X: 0, user_Y: 0, user_yaw: 0, attacker_X: 15, attacker_Y: 0 }
  const play = plays([kill(500, info), end(600)])
  const p = assemble(play, 12, 'reverse')
  assert.deepEqual(
    p.clips.map((c) => c.slot),
    [1, 6],
  )
  assert.equal(p.clips[1].replay, true)
  assert.equal(p.clips[1].impacts[0] - p.clips[1].at, p.dropFrame)
  assert.equal(p.selected[0].hits.length, 1)
  for (const opts of [{ thrusmoke: true }, { user_yaw: 180 }, { user_user_id: null }]) {
    assert.throws(() => assemble(plays([kill(500, { ...info, ...opts }), end(600)]), 12, 'reverse'))
  }
})
