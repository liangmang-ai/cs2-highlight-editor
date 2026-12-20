import { creatorProfiles } from '../scripts/profiles.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {winnerTeam,findPlays} from '../scripts/plan.mjs'
import {composition,cutReport} from '../scripts/rhythm.mjs'
import {storyboard} from '../scripts/world.mjs'
import {finish} from '../scripts/finish.mjs'
import {conform} from '../scripts/director.mjs'
import {trialWindow,sourceStamp,reviewedTrial} from '../scripts/playback.mjs'

const player='76561198000000001', creator={uid:creatorProfiles().find(p => p.editing === 'phrase').uid}
function temp(t) {
  const path=mkdtempSync(join(tmpdir(),'cs2-clutch-'))
  t.after(()=>rmSync(path,{recursive:true,force:true}))
  return path
}
test('numeric and side-name winners agree on T and CT, unknown values do not award a win',()=>{
  for(const [v,w] of [['T',2],['2',2],[2,2],['CT',3],['3',3],[3,3],['',null],['draw',null],[0,null]])
    assert.equal(winnerTeam(v),w)
})
test('documented Major clutch with T winner keeps the plant and last opponent',()=>{
  const e=[
    {event_name:'round_freeze_end',total_rounds_played:9,tick:80664},
    {event_name:'bomb_planted',user_steamid:player,tick:84714},
    {event_name:'round_end',winner:'T',tick:86664},
    ...[84199,85963,85990,86664].map(tick=>({event_name:'player_death',tick,attacker_steamid:player,
      user_steamid:String(tick),user_team_num:3,attacker_team_num:2,attacker_user_id:12,weapon:'ak47',headshot:true}))]
  const roster=[player,'a','b','c','d'].map((steamid,i)=>({steamid,tick:84198,team_num:i?3:2,is_alive:true}))
  const [p]=findPlays(e,roster,player,'auto')
  assert.ok(p.won && p.converted)
  assert.equal(p.clutch,4)
  assert.equal(p.heads,4)
  assert.ok(p.spans.some(s=>s.start<=84714&&84714<s.end))
  assert.ok(p.staging.some(m=>m.kind==='bomb_planted'))
})

const plan={creator,player,fps:60,mode:'auto',sources:[{}],selected:[{converted:true,hits:[84199,85963,85990,86664].map(tick=>({tick}))}],
  frames:1539,dropFrame:1431,limitFrames:3000,clips:[
    {id:'p1_1',source:0,slot:13,at:0,start:84039,end:84778,frames:693,impacts:[150],marks:[
      {kind:'last-teammate',tick:84175},{kind:'bomb_planted',tick:84714}]},
    {id:'p1_2',source:0,slot:13,at:693,start:85877,end:86779,frames:846,impacts:[774,799,1431],
      marks:[{kind:'throw-flashbang',tick:86211},{kind:'fire',tick:86658}]}]}
test('short trial chooses the tight pair in the locked round, not a fixed map or version',()=>{
  assert.deepEqual(trialWindow(plan),{id:'p1_1',source:0,slot:13,start:85877,end:86054})
  assert.throws(()=>trialWindow({...plan,selected:[]}))
})
test('approval is local to the inspected file, matching client and intact audio/video',t=>{
  const root=temp(t), testFile=join(root,'demo.dem')
  writeFileSync(testFile,'test')
  const a={path:testFile,version:14200,map:'de_inferno'}
  const record={source:sourceStamp(testFile,14200,a.map,'14202'),bytes:{},captured:true,reviewed:false}
  const dir=join(root,'p1_1','take0000')
  mkdirSync(dir,{recursive:true})
  for(const name of ['audio.wav','video.mp4']) {record.bytes[name]=2048;writeFileSync(join(dir,name),Buffer.alloc(2048))}
  const save=()=>writeFileSync(join(root,'trial.json'),JSON.stringify(record))
  save()
  assert.equal(reviewedTrial(root,a,'14202'),false)
  record.reviewed=true;save()
  assert.equal(reviewedTrial(root,a,'14202'),true)
  assert.equal(reviewedTrial(root,a,'14203'),false)
  assert.equal(reviewedTrial(root,{...a,map:'de_mirage'},'14202'),false)
  writeFileSync(testFile,'changed')
  assert.equal(reviewedTrial(root,a,'14202'),false)
})
test('a retake has independent camera approvals, no automatic inserts across shots',t=>{
  const root=temp(t),dir=join(root,'world')
  mkdirSync(dir)
  const shots=storyboard(plan)
  assert.deepEqual(shots.filter(s=>s.kind==='bridge').map(s=>s.role),['entry','plant','retake'])
  writeFileSync(join(dir,'shots.json'),JSON.stringify(shots))
  writeFileSync(join(dir,'approved.json'),JSON.stringify(shots.map(s=>s.id)))
  const {plan:p,edit}=finish(root,plan)
  const c=conform(p,edit)
  assert.equal(c.clips[0].inserts.length,2)
  assert.deepEqual(c.clips[1].impacts,[774,799,1431])
  const a=composition(c)
  assert.deepEqual(a.accents,[150,774,1431])
  assert.equal(a.phrase.plantBreak.to,774)
  assert.ok(cutReport(c,a).some(x=>x.role==='plant'))
  const open=shots.find(s=>s.role==='entry')
  open.frames=151
  writeFileSync(join(dir,'shots.json'),JSON.stringify(shots))
  assert.throws(()=>finish(root,plan),/protected/)
})
test('pistol run reserves music space from the first close hit through the last',()=>{
  const p={...plan,dropFrame:55,selected:[{hits:[]}],frames:240,clips:[
    {id:'p1_1',at:0,start:1000,end:1256,frames:240,treatment:'pistol',impacts:[55,150,178,203]}]}
  assert.deepEqual(conform(p).clips[0].space,{from:142,to:203,gain:.55,reason:'pistol-run'})
  assert.equal(conform({...p,creator:undefined}).clips[0].space,undefined)
  const film={...p,fragmovie:true,creator:undefined}
  assert.deepEqual(conform(film).clips[0].space,{from:142,to:203,gain:.72,reason:'pistol-run'})
  assert.equal(conform({...film,clips:[{...p.clips[0], replay:true}]}).clips[0].space,undefined)
})
