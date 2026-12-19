import test from 'node:test'
import assert from 'node:assert/strict'
import { gunContext, collateral } from '../scripts/gunplay.mjs'

const fire = (tick, weapon, props) => ({
  event_name: 'weapon_fire',
  tick,
  user_steamid: 'me',
  weapon: 'weapon_' + weapon,
  ...props,
})
const death = (weapon, user_steamid = 'foe') => ({
  event_name: 'player_death',
  tick: 1000,
  attacker_steamid: 'me',
  attacker_team_num: 2,
  user_steamid,
  user_team_num: 3,
  weapon,
})
const pistol = death('usp_silencer')
const finish = fire(1000, pistol.weapon)
const primary = fire(898, 'm4a1_silencer', { user_active_weapon_ammo: 1 })
const bullet = {
  event_name: 'fire_bullets',
  user_steamid: 'me',
  tick: 898,
  item_def_index: 60,
  num_bullets_remaining: 1,
  user_active_weapon_ammo: 0,
}
const reload = { event_name: 'weapon_reload', tick: 923, user_steamid: 'me' }
const context = (...events) => gunContext([finish, pistol, ...events], 'me', pistol)

test('preserve the last rifle shot through a short pistol burst, independent of parser order', () => {
  assert.deepEqual(context(fire(976, pistol.weapon), primary, { ...reload, user_steamid: 'ally' }), {
    switchTick: 898,
    primary: 'm4a1_silencer',
    empty: false,
  })
  assert.deepEqual(context(fire(927, 'awp'), primary), { switchTick: 927, primary: 'awp', empty: false })
  assert.deepEqual(context(fire(897, 'ak47')), {})
})

test('empty requires a corroborated post-shot zero, never inferred from a pre-shot count', () => {
  assert.equal(context(primary, bullet).empty, true)
  for (const props of [
    { user_active_weapon_ammo: null },
    { user_active_weapon_ammo: 1 },
    { num_bullets_remaining: 2 },
  ])
    assert.equal(context(primary, { ...bullet, ...props }).empty, false)
  assert.equal(context({ ...primary, user_active_weapon_ammo: null }, bullet).empty, false)
  assert.deepEqual(context(primary, { ...bullet, item_def_index: 7 }), {})
})

test('do not skip over an interruption, ambiguous shot or missing killing fire', () => {
  for (const event of [
    reload,
    primary,
    finish,
    fire(938, 'mp9'),
    fire(957, 'knife'),
    fire(940, 'hegrenade'),
    { ...bullet, tick: 964 },
    { ...pistol, user_steamid: 'me', tick: 914 },
  ])
    assert.deepEqual(context(primary, event), {})
  assert.deepEqual(gunContext([primary, fire(999, pistol.weapon)], 'me', pistol), {})
  assert.deepEqual(gunContext([primary, finish], 'me', { ...pistol, user_team_num: 2 }), {})
  assert.deepEqual(context({ ...primary, user_steamid: 'other' }), {})
  assert.deepEqual(context({ ...primary, is_warmup_period: true }), {})
  assert.deepEqual(
    gunContext([{ ...primary, total_rounds_played: 1 }, finish], 'me', {
      ...pistol,
      total_rounds_played: 2,
    }),
    {},
  )
})

const a = death('awp')
const b = death('awp', 'second')
const shot = fire(1000, 'awp')
const run = (...events) => collateral(events, 'me', a)
test('one evidenced shot can have two or more distinct enemy victims', () => {
  assert.equal(run(a, shot, b, fire(1000, 'awp', { user_steamid: 'other' })), 2)
  assert.equal(run(b, a, shot, death('awp', 'third')), 3)
  assert.equal(run(a, b, shot, { ...bullet, tick: 1000, item_def_index: 9 }), 2)
})
test('decline ambiguous shots and ambiguous or unrelated deaths', () => {
  for (const events of [
    [a, b],
    [a, b, shot, shot],
    [a, b, shot, fire(1000, 'deagle')],
    [a, b, fire(999, 'awp')],
    [a, b, shot, { ...bullet, tick: 1000 }],
    [a, b, shot, ...Array(2).fill({ ...bullet, tick: 1000, item_def_index: 9 })],
    [a, b, shot, a],
    [b, death('awp', 'other'), shot],
    [a, b, fire(1000, 'ak47')],
    [a, shot, death('deagle', 'second')],
  ])
    assert.equal(run(...events), null)
  for (const props of [
    { tick: 1001 },
    { attacker_steamid: 'other' },
    { user_steamid: '0' },
    { user_team_num: 2 },
    { user_team_num: null },
    { user_steamid: 'me' },
    { is_warmup_period: true },
  ])
    assert.equal(run(a, shot, { ...b, ...props }), null)
})
test('one fire event for utility, melee or shotguns cannot establish a single-bullet kill', () => {
  for (const weapon of [
    'inferno',
    'hegrenade',
    'knife',
    'xm1014',
    'nova',
    'mag7',
    'sawedoff',
    'unknown',
  ]) {
    const kill = death(weapon)
    assert.equal(collateral([kill, death(weapon, 'other'), fire(1000, weapon)], 'me', kill), null)
  }
})
