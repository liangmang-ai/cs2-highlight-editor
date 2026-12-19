import test from 'node:test'
import assert from 'node:assert/strict'
import { findPlays, assemble } from '../scripts/plan.mjs'
import { direct, conform } from '../scripts/director.mjs'
import { annotate } from '../scripts/shots.mjs'
import { configs } from '../scripts/record.mjs'

const player = 'you'
const ev = (event_name, tick, props = {}) => ({
  event_name,
  tick,
  user_steamid: player,
  user_user_id: 2,
  ...props,
})
const live = (tick = 100, n = 1) => ev('round_freeze_end', tick, { total_rounds_played: n - 1 })
const end = (tick = 1200) => ev('round_end', tick, { winner: 3 })
const fire = (tick, weapon = 'ak47', props = {}) =>
  ev('weapon_fire', tick, { weapon: 'weapon_' + weapon, ...props })
const kill = (tick, weapon = 'ak47', props = {}) =>
  ev('player_death', tick, {
    weapon,
    attacker_steamid: player,
    attacker_user_id: 2,
    attacker_team_num: 3,
    user_team_num: 2,
    user_steamid: 'victim',
    user_user_id: 4,
    attacker_X: 0,
    attacker_Y: 0,
    user_X: 40,
    user_Y: 0,
    user_yaw: 180,
    ...props,
  })
function planFor(events, roster = [], samples = [], seconds = 45) {
  const plays = findPlays(events, roster, player, 'auto').map((p) => ({ ...p, source: 0 }))
  annotate(plays, events, player, samples)
  return direct(assemble(plays, seconds, 'auto'), seconds)
}
const cut = (events, roster = [], rows = []) => conform(planFor(events, roster, rows))
const shot = (weapon, props = {}) =>
  cut([live(), fire(500, weapon), kill(500, weapon, props), end()]).clips[0]

test('no-frag defuse survives ranking, zero personal impacts and no invented timer', () => {
  const events = [
    live(),
    ev('bomb_planted', 200, { user_steamid: 'them' }),
    ev('bomb_begindefuse', 450),
    ev('bomb_defused', 1090),
    end(1090),
  ]
  const roster = [
    { tick: 1089, steamid: player, team_num: 3, is_alive: true },
    { tick: 1089, steamid: 'them', team_num: 2, is_alive: true },
  ]
  const source = planFor(events, roster)
  const plan = conform(source)
  const [c] = plan.clips
  assert.equal(c.treatment, 'defuse')
  assert.equal(plan.selected[0].objective.opponentsAlive, 1)
  assert.equal(plan.selected[0].objective.tight, null)
  assert.deepEqual(c.impacts, [])
  assert.equal(c.slot, 3)
  assert.equal(c.outcomeFrame, plan.dropFrame)
  assert.equal(c.space.to, plan.dropFrame)
  assert.equal(c.marks.at(-1).frame, plan.dropFrame)
  assert.ok(c.start < 450 && c.end > 1090)
  assert.equal(Object.keys(configs('check', 'local', plan.clips)).length, 4)
  assert.throws(() => planFor(events, roster, [], 4), /No complete/)
})

test('actual abort, fight and resumed defuse keep one continuous view with a final release', () => {
  const events = [
    live(),
    ev('bomb_planted', 220, { user_steamid: 'them' }),
    ev('bomb_begindefuse', 400),
    ev('bomb_abortdefuse', 410),
    fire(460),
    kill(460),
    ev('bomb_begindefuse', 540),
    ev('bomb_defused', 860),
    end(860),
  ]
  const plan = cut(events)
  assert.equal(plan.clips.length, 1)
  const [c] = plan.clips
  assert.deepEqual(
    c.marks.map((m) => m.kind),
    ['touch', 'stop', 'fire', 'resume', 'defusing', 'defused'],
  )
  assert.deepEqual(
    c.segments.map((s) => s.speed),
    [1],
  )
  assert.ok(c.impacts[0] < plan.dropFrame)
  assert.match(c.reason, /中断/)
  assert.doesNotMatch(c.reason, /骗拆/)
})

test('flash setup and credited teammate finish are music cues, not a kill by the thrower', () => {
  const assist = [
    live(),
    fire(230, 'flashbang'),
    ev('flashbang_detonate', 310),
    kill(356, 'ak47', {
      attacker_steamid: 'ally',
      attacker_user_id: 5,
      assistedflash: true,
      assister_steamid: player,
      assister_user_id: 2,
      assister_team_num: 3,
    }),
    end(),
  ]
  const plan = cut(assist)
  const [c] = plan.clips
  assert.equal(c.treatment, 'flash-assist')
  assert.equal(c.slot, 3)
  assert.deepEqual(c.impacts, [])
  assert.equal(plan.dropFrame, c.marks.at(-1).frame)
  assert.equal(c.space.to, plan.dropFrame)
  const reel = cut([...assist, live(1500, 2), fire(1800), kill(1800), end(2200)])
  assert.deepEqual(
    reel.clips.map((c) => c.treatment),
    ['flash-assist', 'duel'],
  )
  assert.equal(reel.clips.flatMap((c) => c.impacts).length, 1)
  assert.throws(
    () => planFor(assist.filter((e) => e.event_name !== 'flashbang_detonate')),
    /No complete/,
  )
})

test('self flash protects utility before a sniper shot and does not earn slow motion', () => {
  const plan = cut([
    live(),
    fire(200, 'flashbang'),
    ev('flashbang_detonate', 300),
    ev('player_blind', 300, { user_steamid: 'victim', attacker_steamid: player, blind_duration: 2 }),
    fire(375, 'awp'),
    kill(375, 'awp'),
    end(),
  ])
  const [c] = plan.clips
  assert.equal(c.treatment, 'flash')
  assert.ok(c.start < 200)
  assert.equal(plan.slowCandidate, undefined)
  assert.equal(c.camera, undefined)
  assert.deepEqual(
    c.marks.map((m) => m.kind),
    ['utility-setup', 'flash', 'fire'],
  )
})

test('a fast trade keeps the teammate loss on the first pass and a short victim replay', () => {
  const samples = Array.from({ length: 19 }, (_, i) => ({
    tick: 482 + i,
    pitch: 0,
    yaw: Math.min(0, Math.max(-36, (i - 17) * 6)),
  }))
  const plan = cut(
    [
      live(),
      ev('player_death', 364, {
        user_steamid: 'ally',
        user_team_num: 3,
        attacker_steamid: 'victim',
        attacker_team_num: 2,
      }),
      fire(500),
      kill(500),
      end(),
    ],
    [],
    samples,
  )
  const [a, b] = plan.clips
  assert.ok(a.start < 364 && b.start > 364 && b.start < 500)
  assert.equal(a.marks[0].kind, 'trade-loss')
  assert.equal(a.space.reason, 'trade')
  assert.equal(b.replay, true)
  assert.equal(b.slot, 5)
  assert.equal(plan.selected[0].hits.length, 1)
})

test('one rifle round with two victims gets one beat and readable killfeed tail', () => {
  const plan = cut([
    live(),
    fire(500, 'awp'),
    kill(500, 'awp'),
    kill(500, 'awp', { user_steamid: 'other', penetrated: 1 }),
    end(),
  ])
  const [c] = plan.clips
  assert.equal(c.treatment, 'collateral')
  assert.equal(c.impacts.length, 2)
  assert.equal(new Set(c.impacts).size, 1)
  assert.equal(c.marks.filter((m) => m.kind === 'collateral').length, 1)
  assert.ok(c.frames - c.impacts[0] >= 100)
  assert.equal(plan.slowCandidate, undefined)
})

test('magazine switch, deliberate taps, low health and stealth get different cuts', () => {
  const swap = cut([
    live(),
    fire(400, 'awp'),
    fire(500, 'deagle'),
    kill(500, 'deagle', { headshot: true }),
    end(),
  ])
  assert.equal(swap.clips[0].treatment, 'sidearm')
  assert.ok(swap.clips[0].start < 400)
  assert.doesNotMatch(swap.clips[0].reason, /打空/)
  const taps = cut([
    live(),
    fire(300, 'deagle'),
    kill(300, 'deagle', { headshot: true }),
    fire(350, 'deagle'),
    kill(350, 'deagle', { headshot: true, user_steamid: 'other' }),
    end(),
  ])
  assert.equal(taps.clips[0].treatment, 'pistol')
  assert.deepEqual(
    taps.clips[0].segments.map((s) => s.speed),
    [1],
  )
  assert.equal(shot('ak47', { attacker_health: 5 }).treatment, 'low-hp')
  assert.equal(shot('ak47', { attacker_health: 16 }).treatment, 'duel')
  assert.equal(shot('awp', { noscope: true }).treatment, 'noscope')
  assert.equal(shot('taser').treatment, 'taser')
  assert.ok(shot('knife_karambit').start < shot('ak47').start)
})

test('jump montage requires a jump plus airborne shot, never just a nearby jump', () => {
  const jump = (state) =>
    cut([
      live(),
      ev('player_jump', 460),
      fire(500, 'awp', { user_is_airborne: state }),
      kill(500, 'awp', { attacker_is_airborne: true }),
      end(),
    ])
  assert.equal(jump(false).clips[0].treatment, 'scope')
  assert.equal(jump(true).clips[0].treatment, 'air')
  assert.equal(jump(true).slowCandidate, undefined)
})

test('retiming an earlier shot moves outcome markers and music space together', () => {
  const plan = planFor([
    live(),
    ev('bomb_planted', 250, { user_steamid: 'them' }),
    ev('bomb_begindefuse', 500),
    ev('bomb_defused', 820),
    end(820),
  ])
  const changed = conform(plan, { clips: { p1_1: { speeds: [{ from: 0, to: 24, speed: 0.5 }] } } })
  const [c] = changed.clips
  assert.equal(changed.dropFrame, plan.dropFrame + 24)
  assert.equal(c.marks.at(-1).frame, changed.dropFrame)
  assert.equal(c.space.to, changed.dropFrame)
})
