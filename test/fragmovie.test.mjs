import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { axis } from '../scripts/world.mjs'
import { configs } from '../scripts/record.mjs'
import { score } from '../scripts/score.mjs'
import { finish } from '../scripts/finish.mjs'
import { editTimeline } from '../scripts/timeline.mjs'

test('camera axis requires a unique, unobstructed aligned shot',()=>{
  const a={event_name:'fire_bullets',tick:1,user_steamid:'p',origin_x:1,origin_y:0,origin_z:63,angles_x:0,angles_y:0}
  const b={event_name:'player_death',tick:1,attacker_steamid:'p',headshot:true,user_X:601,user_Y:0,user_Z:0}
  assert.deepEqual(axis([a,b],'p',1),[1,0,63,601,0,63])
  for(const bad of [{thrusmoke:true},{user_Y:80},{penetrated:1},{attackerblind:true}])
    assert.equal(axis([a,{...b,...bad}],'p',1),undefined)
  assert.equal(axis([a,b,b],'p',1),undefined)
})

test('world commands isolated, seek lands before prep and rejects injected commands',()=>{
  const c={target:'76561198000000000',id:'p1_1',slot:4,start:10000,end:10050,command:'agy_world_orbit 200 -38 14 112 51 14 1'}
  const f=configs('test','take',[c])
  assert.match(f['test.cfg'],/demo_gototick 9680/)
  assert.match(f['test_p1_1_start.cfg'],/agy_world_orbit/)
  assert.match(f['test_p1_1_end.cfg'],/agy_world_stop/)
  assert.throws(()=>configs('test','take',[{...c,command:c.command+';quit'}]))
})
test('accepted line adds 72 frames. The score follows the new timeline exactly',t=>{
  const dir=mkdtempSync(join(tmpdir(),'cs2-movie-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const world=join(dir,'world')
  mkdirSync(world)
  const id='p1_1'
  const p={frames:120,dropFrame:60,clips:[{id,source:0,at:0,start:0,end:128,frames:120,impacts:[60]}]}
  writeFileSync(join(world,'shots.json'),JSON.stringify([{id,kind:'line',source:0,tick:64,from:47,frames:24}]))
  assert.throws(()=>finish(dir,p))
  writeFileSync(join(world,'approved.json'),JSON.stringify([id]))
  const {plan,edit}=finish(dir,p)
  const cut=editTimeline(plan,edit)
  assert.equal(cut.frames,192)
  assert.equal(cut.dropFrame,99)
  const {path,alignment}=score(dir,cut)
  assert.equal(readFileSync(path).length,44+192*800*4)
  assert.equal(alignment.matches[0].frame,99)
  assert.equal(p.clips[0].line,undefined)
})

test('a spare budget never slows the approach or shifts the shots, only the closing hold',async t=>{
  const {storyboard}=await import('../scripts/world.mjs')
  const dir=mkdtempSync(join(tmpdir(),'cs2-camera-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const clips=[
    {id:'p1_1',source:0,start:100,end:260,at:0,frames:150,impacts:[100],camera:{frames:40}},
    {id:'p2_1',source:0,start:500,end:660,at:150,frames:150,impacts:[225,240]},
  ]
  const p={frames:300,dropFrame:100,limitFrames:500,clips}
  const shots=storyboard(p)
  assert.deepEqual(shots.map(s=>s.factor),[1,4])
  const world=join(dir,'world')
  mkdirSync(world)
  writeFileSync(join(world,'shots.json'),JSON.stringify(shots))
  writeFileSync(join(world,'approved.json'),JSON.stringify(shots.map(s=>s.id)))
  const {plan,edit}=finish(dir,p)
  const result=editTimeline(plan,edit)
  assert.equal(result.frames,420)
  assert.equal(result.dropFrame,100)
  assert.deepEqual(result.clips[1].impacts,[225,240])
  assert.equal(result.clips[1].at+result.clips[1].external.from,260)
  assert.deepEqual(storyboard({...p,limitFrames:300}).map(s=>s.factor),[1,1])
})
