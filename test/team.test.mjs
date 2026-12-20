import test from 'node:test'
import assert from 'node:assert/strict'
import { teamRelay } from '../scripts/team.mjs'

const id = i => String(76561198000000000n + BigInt(i))
const hit = (tick, i, more = {}) => ({
  event_name: 'player_death', total_rounds_played: 2, tick,
  attacker_team_num: 3, user_team_num: 2, attacker_steamid: id(i), attacker_user_id: i,
  attacker_name: 'hero' + i, user_steamid: id(tick), user_name: 'target',
  headshot: true, weapon: 'usp_silencer', ...more
})
const options = { player: ' hero1 ', round: 3, start: 1840, end: 2360, lead: 348, latency: 2 }
const burst = [hit(2054,1),hit(2076,2),hit(2131,1),hit(2184,2),hit(2220,3)]

test('team: three POVs use one capture clock and keep the real gap through every cut', () => {
  const plan = teamRelay([...burst].reverse(),options)
  assert.deepEqual(plan.views.map(v => v.slot),[2,3,4])
  assert.deepEqual(plan.kills.map(k => k.frame),[348,368,420,470,503])
  assert.deepEqual(plan.cuts.map(c => c.owner),[0,1,0,1,2])
  assert.equal(plan.headshots,5)
  assert.equal(plan.elapsedSeconds,166/64)
  for (const [i,c] of plan.cuts.entries()) {
    assert.equal(c.sourceFrame,c.from-plan.at)
    if (i) assert.equal(c.from,plan.cuts[i-1].to)
    const k=plan.kills[i]
    assert.ok(c.from<=k.frame && k.frame<c.to)
    assert.equal(k.frame-c.from+c.sourceFrame,k.sourceFrame)
  }
})
test('team: exclude warmup, friendly fire, suicide, other rounds and the other team', () => {
  const events=[hit(2010,3,{is_warmup_period:true}),hit(2020,4,{user_team_num:3}),
    hit(2030,5,{user_steamid:id(5)}),hit(2040,6,{total_rounds_played:0}),
    hit(2041,7,{attacker_team_num:2,user_team_num:3}),hit(2044,8,{attacker_steamid:null}),
    hit(2054,1,{attacker_team_num:'CT',user_team_num:'T'}),
    hit(2076,2,{attacker_user_id:undefined,headshot:false})]
  const p=teamRelay(events,{...options,player:id(1)})
  assert.equal(p.kills.length,2)
  assert.equal(p.headshots,1)
  assert.equal(p.views[1].slot,null)
})
test('team: simultaneous impacts are counted once each, with an explicit missing angle flag', () => {
  const p=teamRelay([hit(2054,1),hit(2054,2),hit(2060,3),hit(2092,3)],options)
  assert.equal(p.kills.length,4)
  assert.deepEqual(p.kills.map(k=>!!k.needsCoverage),[false,true,true,false])
  assert.deepEqual(p.cuts.map(c=>c.owner),[0,2])
})
test('team: reject wrong names, duplicate names, solo streaks, multiple sequences and short takes', () => {
  for (const events of [[hit(2010,1),hit(2090,1)], [hit(2010,1),hit(2050,2,{attacker_name:'hero1'})],
    [...burst,hit(2500,1),hit(2530,2)]]) assert.throws(()=>teamRelay(events,options))
  for (const patch of [{round:0},{player:'hero'},{lead:-1},{gap:0},{start:2055},{end:2220},
    {latency:16},{start:2054,latency:-1}]) assert.throws(()=>teamRelay(burst,{...options,...patch}))
})
test('team: same POV consecutive shots stay together and an early music cue trims pre-roll only', () => {
  const a=teamRelay([hit(2054,1),hit(2086,1),hit(2180,2)],{...options,lead:20})
  assert.equal(a.cuts.length,2)
  assert.equal(a.cuts[0].from,0)
  assert.equal(a.cuts[0].sourceFrame,183)
  assert.equal(a.kills[0].frame,20)
})
