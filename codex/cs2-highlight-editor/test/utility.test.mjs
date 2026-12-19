import assert from 'node:assert/strict'
import test from 'node:test'
import { utilityContext } from '../scripts/utility.mjs'

const kill = {
  event_name: 'player_death',
  tick: 1000,
  weapon: 'awp',
  attacker_steamid: 'me',
  attacker_team_num: 2,
  user_steamid: 'opponent',
  user_team_num: 3,
  total_rounds_played: 7,
}
const run = (events, extra = {}, player = 'me') => utilityContext(events, player, { ...kill, ...extra })
const event = (event_name, tick, extra = {}) => ({ event_name, tick, user_steamid: 'me', ...extra })
const toss = (tick, weapon, who = 'me') =>
  event('weapon_fire', tick, { weapon: 'weapon_' + weapon, user_steamid: who })
const hurt = (tick, weapon) =>
  event('player_hurt', tick, { weapon, attacker_steamid: 'me', user_steamid: 'opponent', dmg_health: 4 })
const fire = event('inferno_startburn', 877, { entityid: 102 })
const det = event('hegrenade_detonate', 1000)
const he = toss(888, 'hegrenade')
const flash = toss(670, 'flashbang')
const pop = event('flashbang_detonate', 782, { entityid: 462 })
const blind = event('player_blind', 782, {
  attacker_steamid: 'me',
  user_steamid: 'opponent',
  entityid: 462,
  blind_duration: 4.98,
})

test('a verified flash into a scoped kill preserves the throw and requires evidence for this victim', () => {
  assert.deepEqual(run([flash, pop, blind]), {
    kind: 'flash',
    setupTick: 670,
    effectTick: 782,
    evidence: 'player_blind',
    chain: ['flash'],
  })
  assert.equal(run([flash, blind])?.kind, 'flash')
  for (const fields of [
    { user_steamid: 'me' },
    { attacker_steamid: 'other' },
    { entityid: 1 },
    { blind_duration: 1.03 },
    { blind_duration: null },
  ])
    assert.equal(run([flash, pop, { ...blind, ...fields }]), null)
  assert.equal(run([pop, blind]), null)
  assert.equal(run([flash, { ...pop, tick: 720 }, blind]), null)
  assert.equal(run([flash, pop], { attackerblind: true }), null)
  assert.equal(run([flash, toss(760, 'flashbang'), pop, blind]), null)
})

test('credited teammate flash has different perspectives, never credits a third party', () => {
  const support = [
    toss(796, 'flashbang', 'support'),
    event('flashbang_detonate', 915, { user_steamid: 'support' }),
  ]
  const credit = { assistedflash: true, assister_steamid: 'support', assister_team_num: 2 }
  assert.equal(run(support, credit)?.kind, 'teammate-flash')
  assert.equal(run(support, credit, 'support')?.kind, 'flash-assist')
  assert.equal(run(support, credit, 'other'), null)
  assert.equal(run(support, { ...credit, assistedflash: false }), null)
  assert.equal(run(support, { ...credit, assister_team_num: 3 }), null)
  assert.equal(run([support[0], pop], credit), null)
})

test('HE preserves the earliest relevant throw in a fire + HE kill', () => {
  const lethal = { weapon: 'hegrenade' }
  const events = [det, hurt(904, 'inferno'), he, fire, toss(797, 'molotov'), hurt(1000, 'hegrenade')]
  assert.deepEqual(run(events, lethal), {
    kind: 'he',
    setupTick: 797,
    effectTick: 1000,
    evidence: 'player_death',
    chain: ['fire', 'he'],
  })
  assert.equal(events[0], det)
  assert.equal(run([he], lethal)?.setupTick, 888)
  assert.equal(run([det], lethal), null)
  assert.equal(run([he, det]), null)
  assert.equal(run([he, det, hurt(1000, 'hegrenade')])?.kind, 'he')
  assert.equal(run([he, { ...det, tick: 970 }, hurt(1000, 'hegrenade')]), null)
})

test('fire setups need positive damage on the right target from an active burn', () => {
  const last = hurt(994, 'inferno')
  const end = event('inferno_expire', 940, { entityid: 102 })
  for (const item of ['molotov', 'incgrenade']) {
    const setup = [toss(783, item), fire]
    assert.equal(run(setup, { weapon: 'inferno' })?.kind, 'fire')
    assert.deepEqual(run([...setup, hurt(968, 'inferno'), last]), {
      kind: 'fire',
      setupTick: 783,
      effectTick: 877,
      evidence: 'player_hurt',
      chain: ['fire'],
    })
    assert.equal(run([...setup, end, last]), null)
    assert.equal(run([...setup, { ...end, entityid: 103 }, last])?.kind, 'fire')
    assert.equal(run([...setup, last], { tick: 1200 }), null)
    for (const fields of [{ user_steamid: 'other' }, { attacker_steamid: 'other' }, { dmg_health: 0 }])
      assert.equal(run([...setup, { ...last, ...fields }]), null)
  }
})

test('thrusmoke also needs a unique nearby own smoke, with full 3D positions', () => {
  const shot = {
    thrusmoke: true,
    attacker_X: 0,
    attacker_Y: 0,
    attacker_Z: 0,
    user_X: 550,
    user_Y: 0,
    user_Z: 0,
  }
  const smoke = toss(861, 'smokegrenade')
  const cloud = event('smokegrenade_detonate', 951, { entityid: 259, x: 520, y: 87, z: 6 })
  assert.equal(run([smoke, cloud], shot)?.kind, 'smoke')
  assert.equal(run([smoke, cloud], { ...shot, thrusmoke: false }), null)
  assert.equal(run([smoke, cloud], { ...shot, user_Z: null }), null)
  assert.equal(run([smoke, cloud], { ...shot, tick: 1300 }), null)
  assert.equal(run([smoke, cloud, event('smokegrenade_expired', 999, { entityid: 259 })], shot), null)
  assert.equal(run([smoke, cloud, { ...cloud, user_steamid: 'other', entityid: 260 }], shot), null)
  assert.equal(
    run([smoke, cloud, { ...cloud, tick: 200, user_steamid: 'other', entityid: 260 }], shot),
    null,
  )
  for (const fields of [{ user_steamid: 'other' }, { x: 620 }, { y: 500 }, { z: 260 }])
    assert.equal(run([smoke, { ...cloud, ...fields }], shot), null)
})

test('rejects warmup, cross-round throws, teammate kills and missing attribution', () => {
  const events = [flash, pop, blind]
  for (const extra of [
    { is_warmup_period: true },
    { user_team_num: 2 },
    { user_steamid: null },
    { attacker_steamid: 'other' },
  ])
    assert.equal(run(events, extra), null)
  assert.equal(run([...events, event('round_freeze_end', 700)]), null)
  assert.equal(run([{ ...flash, total_rounds_played: 6 }, pop, blind]), null)
  assert.equal(run([{ ...flash, is_warmup_period: true }, pop, blind]), null)
})
