import test from 'node:test'
import assert from 'node:assert/strict'
import { sightline } from '../scripts/shots.mjs'

const player = 'me'
const hit = { tick: 500, fire: 500, weapon: 'awp' }
const fire = {
  event_name: 'fire_bullets',
  tick: 500,
  user_steamid: player,
  origin_x: 0,
  origin_y: 0,
  origin_z: 64,
  angles_x: 0,
  angles_y: 0,
}
const death = {
  event_name: 'player_death',
  tick: 500,
  weapon: 'awp',
  attacker_steamid: player,
  user_X: 1000,
  user_Y: 0,
  user_Z: 0,
  hitgroup: 'head',
}
const point = { event_name: 'bullet_impact', tick: 500, user_steamid: player, x: 1001, y: 2, z: 65 }
test('sniper cues distinguish measured events near the victim from projected camera references', () => {
  const estimate = sightline([fire, death], player, hit)
  assert.equal(estimate.evidence, 'estimated-aim')
  assert.equal(estimate.command, 'agy_world_line 150 0 0 64 1000 0 64 1')
  const nearby = sightline([fire, death, point], player, hit)
  assert.equal(nearby.evidence, 'nearby-impact')
  assert.equal(nearby.command, 'agy_world_line 150 0 0 64 1001 2 65 1')
})
test('uncertain shot or wall behind the target never becomes a bullet cue', () => {
  for (const events of [
    [fire, death, death],
    [fire, death, point, point],
    [fire, death, { ...point, x: 1300 }],
    [fire, death, { ...point, z: 100 }],
    [fire, { ...death, user_X: 32 }],
    [{ ...fire, angles_y: 30 }, death],
    [death],
  ])
    assert.equal(sightline(events, player, hit), undefined)
  for (const fields of [
    { smoke: true },
    { blind: true },
    { noScope: true },
    { penetrated: 1 },
    { fire: 490 },
    { weapon: 'ak47' },
  ])
    assert.equal(sightline([fire, death], player, { ...hit, ...fields }), undefined)
})
