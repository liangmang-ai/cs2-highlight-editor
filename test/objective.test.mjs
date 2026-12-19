import test from 'node:test'
import assert from 'node:assert/strict'
import { objectiveBeat } from '../scripts/objective.mjs'

const player = 'ct'
const event = (event_name, tick, extra = {}) => ({ event_name, tick, user_steamid: player, ...extra })
const plant = event('bomb_planted', 13361, { site: 184, user_steamid: 't' })
const begin = event('bomb_begindefuse', 14592, { haskit: false })
const done = event('bomb_defused', 15232, { site: 184, user_user_id: 9, user_team_num: 3 })
const check = (events, winner = 3) =>
  objectiveBeat(events, player, { tick: 10699 }, { tick: 15232, winner })

test('observed public Mirage R2 keeps the final duel and uninterrupted ten-second defuse', () => {
  const events = [
    plant,
    event('weapon_fire', 14432),
    event('weapon_fire', 14443),
    event('weapon_fire', 14454),
    event('player_death', 14454, { attacker_steamid: player, user_steamid: 't', user_team_num: 2 }),
    event('player_death', 14483, { attacker_steamid: 'mate', user_steamid: 'other', user_team_num: 2 }),
    begin,
    done,
  ]
  const data = check(events.reverse())
  assert.equal(events[0], done)
  assert.deepEqual(data, {
    kind: 'defuse',
    slot: 10,
    start: 14352,
    end: 15328,
    tick: 15232,
    beginTick: 14592,
    plantTick: 13361,
    hasKit: false,
    interrupted: false,
    interruptions: [],
    fightTicks: [14454],
    marginTicks: null,
    tight: null,
  })
})

test('zero kills qualify on confirmed success even when begin, kit and timer evidence are absent', () => {
  const data = check([event('bomb_defused', 15232, { user_user_id: 0 })])
  assert.deepEqual(data.fightTicks, [])
  assert.equal(data.slot, 1)
  assert.equal(data.beginTick, null)
  assert.equal(data.hasKit, null)
  assert.ok(data.start <= 15232 - 640)
  assert.equal(data.tight, null)
})

test('only a matching begin, abort and subsequent restart demonstrate interruption', () => {
  const earlier = event('bomb_begindefuse', 14100, { haskit: true })
  const abort = event('bomb_abortdefuse', 14132)
  const full = check([plant, earlier, abort, begin, done])
  assert.ok(full.interrupted)
  assert.deepEqual(full.interruptions, [{ beginTick: 14100, abortTick: 14132, resumeTick: 14592 }])
  assert.ok(full.start < 14100)
  assert.equal(full.beginTick, 14592)
  assert.equal(full.hasKit, false)
  for (const attempts of [
    [earlier, begin],
    [earlier, { ...abort, user_steamid: 'mate' }, begin],
    [abort, begin],
    [earlier, abort],
  ]) {
    assert.equal(check([plant, ...attempts, done]).interrupted, false)
  }
})

test('only an explicit, consistent bomb deadline can establish a close finish', () => {
  const detail = check([{ ...plant, blowTick: 15250 }, begin, done])
  assert.equal(detail.marginTicks, 18)
  assert.equal(detail.tight, true)
  assert.equal(check([plant, begin, { ...done, blowTick: 15300 }]).tight, false)
  assert.equal(
    check([
      { ...plant, blowTick: 15250 },
      { ...done, blowTick: 15251 },
    ]).tight,
    null,
  )
  assert.equal(check([plant, { ...done, blowTick: 15230 }]).tight, null)
})

test('ignore incomplete attempts, other defusers, warmup and contradictory outcomes', () => {
  for (const events of [
    [begin],
    [{ ...done, user_steamid: 'mate' }],
    [{ ...done, is_warmup_period: true }],
    [{ ...done, tick: 15233 }],
    [{ ...done, user_team_num: 2 }],
    [event('bomb_exploded', 15232), done],
    [event('player_death', 14900), done],
    [plant, { ...done, site: 185 }],
  ])
    assert.equal(check(events), null)
  assert.equal(check([plant, begin, done], 2), null)
})
