import { creatorProfiles, creatorProfile, usesPhraseTiming } from '../scripts/profiles.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { reference, candidates, loudWindows } from '../scripts/creator-study.mjs'
import { focusRound, creatorCues } from '../scripts/creator.mjs'

const { uid, name } = creatorProfiles().find(p => p.editing === 'phrase')
const meta = { id: 'BV14hjd67EBJ', uploader_id: uid, title: '例', view_count: 100001, duration: 10, http_headers: {cookie:'private'} }
test('creator study enforces exact metadata, excludes boundaries and drops headers', () => {
  assert.equal(reference(meta, uid).views, 100001)
  assert.ok(!JSON.stringify(reference(meta, uid)).includes('private'))
  for (const patch of [{view_count:100000}, {uploader_id:'another'}, {duration:0}, {id:'../foo'}, {is_live:true}])
    assert.equal(reference({...meta,...patch},uid), null)
})
test('nearby visual changes merge and silence creates no peaks', () => {
  assert.deepEqual(candidates([0,40,240,240,240,240,0],1), [{second:0.25, change:200},{second:0.75,change:240}])
  assert.deepEqual(loudWindows(Buffer.alloc(1600)), [])
})
const single = [{map:'de_inferno',players:[{name:'Opponent'}]}]
const plays = [{round:1,hits:[],score:100}, {round:13,hits:[100,130,201,500].map(tick=>({tick,fire:tick-3,headshot:true,weapon:'usp_silencer'}))}]
const args = {round:'13', expect:'de_inferno:USP-S:4:4:Opponent'}
test('round lock preempts the higher scoring round and leaves ordinary ranking alone', () => {
  assert.deepEqual(focusRound(plays,single,args), [plays[1]])
  assert.equal(focusRound(plays,single,{}), plays)
})
test('round lock fails closed on missing or ambiguous round, weapon, map, count or roster mismatch', () => {
  for (const expect of ['de_inferno:m4a1:4:4','de_mirage:USP-S:4:4','de_inferno:USP-S:4:3','de_inferno:USP-S:3:3','de_inferno:USP-S:4:4:other','bad'])
    assert.throws(()=>focusRound(plays,single,{...args,expect}))
  for (const round of [undefined,'12','0','3.5']) assert.throws(()=>focusRound(plays,single,{...args,round}))
  assert.throws(()=>focusRound(plays,[...single,...single],args))
})
test('only an explicit catalog selection activates creator timing, including previously saved plans', () => {
  const plain = { selected: plays, player: name, round: 13 }
  assert.equal(usesPhraseTiming(plain), false)
  assert.equal(usesPhraseTiming({...plain, creator: { uid: 'unregistered' }}), false)
  assert.equal(usesPhraseTiming({...plain, creator: { uid }}), true)
  assert.equal(creatorProfile(uid), creatorProfile(name))
  assert.deepEqual(creatorCues(name, plays), creatorCues(uid, plays))
  assert.throws(() => creatorProfile('../profile'), /Unknown creator/)
  assert.throws(() => creatorProfile(''), /Unknown creator/)
})
test('creator cues keep bursts together and handle objectives', () => {
  const r=creatorCues(name,plays)
  assert.deepEqual(r.rounds[1].groups.map(x=>x.length),[3,1])
  assert.equal(r.rounds[1].cues.at(-1).replayCandidate,500)
  assert.equal(r.rounds[0].groups.length,0)
  assert.throws(()=>creatorCues('unregistered',plays))
})

import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rememberDisplay, gameArgs } from '../scripts/display.mjs'
import { withLead, shapeCreator, approveReverse, pulseFrames } from '../scripts/creator.mjs'
import { assemble } from '../scripts/plan.mjs'
import { direct, conform } from '../scripts/director.mjs'
import { captureSessions, configs } from '../scripts/record.mjs'
import { storyboard } from '../scripts/world.mjs'
import { score } from '../scripts/score.mjs'

function folder(t) {
  const path=mkdtempSync(join(tmpdir(),'creator-test-'))
  t.after(()=>rmSync(path,{force:true,recursive:true}))
  return path
}

test('launch always inherits resolution and window mode', () => {
  const args=gameArgs('hl_0123456789ab')
  assert.doesNotMatch(args, /(^|\s)-(?:w|h|width|height|full|fullscreen|window|windowed|freq|refresh)\b/i)
  assert.match(args, /-insecure \+sv_lan 1/)
  assert.throws(()=>gameArgs('evil -w 1280'))
})
test('only display fields are restored, unrelated bytes and the running client are protected', t => {
  const root=folder(t), file=join(root,'test.txt'), backup=join(root,'before.json')
  const body='"setting.defaultres" "1920"\r\n"setting.defaultresheight" "1440"\r\n"setting.fullscreen" "1"\r\n"setting.refreshrate_numerator" "144"\r\n"other" "1"\r\n'
  writeFileSync(file,body)
  const restore=rememberDisplay(file,backup)
  assert.equal(restore(()=>false),false)
  assert.equal(JSON.parse(readFileSync(backup)).defaultresheight,'1440')
  const changed=body.replace('1440','1080').replace('fullscreen" "1','fullscreen" "0').replace('other" "1','other" "3')
  writeFileSync(file,changed)
  assert.throws(()=>restore(()=>true))
  assert.equal(readFileSync(file,'utf8'),changed)
  assert.equal(restore(()=>false),true)
  assert.equal(readFileSync(file,'utf8'),body.replace('other" "1','other" "3'))
})
test('missing display file or unknown video format prevents capture', t => {
  const root=folder(t), file=join(root,'test.txt')
  assert.throws(()=>rememberDisplay(file,join(root,'snapshot')))
  writeFileSync(file,'bad')
  assert.throws(()=>rememberDisplay(file,join(root,'snapshot')))
})
const player='76561198000000001'
const action={source:0,round:13,slot:4,activity:[304,560,700,790],frames:240,
  spans:[{start:620,end:876}],score:60,heads:2,clutch:0,hits:[700,790].map((tick,i)=>({
    tick,start:620,setupTick:tick,fire:tick,weapon:'usp_silencer',headshot:true,front:true,fired:true,victimSlot:i+1
  }))}
const context=[
  {event_name:'round_freeze_end',tick:105,total_rounds_played:12},
  ...[304,560].map((tick,i)=>({event_name:'weapon_fire',tick,user_steamid:player,weapon:i?'weapon_flashbang':'weapon_hegrenade'})),
  ...[1,2].map(n=>({event_name:'player_hurt',tick:350,attacker_steamid:player,user_steamid:'7656119800000000'+(n+1),weapon:'hegrenade',
     user_team_num:2,attacker_team_num:3,user_user_id:n,user_health:30,dmg_health:n*20}))
]
function example(play) {
  const plan=direct({player,sources:[{}],...assemble([play],30,'auto')},30)
  return shapeCreator(plan,uid)
}
test('a real multi-player HE earns a reviewed reverse and a safe POV return before first shot', () => {
  const p=example(withLead(action,context,player,1800))
  assert.equal(p.selected[0].lead.reaction.slot,3)
  assert.equal(p.clips.length,3)
  const shots=storyboard(p)
  assert.equal(shots.find(s=>s.kind==='cutaway').slot,3)
  assert.equal(shots.find(s=>s.kind==='orbit').factor,1)
  assert.equal(captureSessions(p).length,2)
  for(const batch of captureSessions(p)) configs('test','out',batch.clips)
  assert.equal(approveReverse(p,null).frames,p.clips.at(-1).at)
  assert.equal(approveReverse(p,'p1_3'),p)
  const done=conform(p)
  assert.equal(done.clips.filter(c=>!c.replay).flatMap(c=>c.impacts).length,2)
  assert.equal(done.dropFrame,done.clips[1].impacts[0])
})
test('never drop intervening kills, borrow another round, exceed budget or replay a smoked final kill', () => {
  assert.equal(withLead(action,context,player,240),action)
  assert.equal(withLead({...action,round:12},context,player,1800).lead,undefined)
  const busy=withLead(action,[...context,{tick:425,event_name:'player_death'}],player,1800)
  assert.equal(busy.spans.length,1)
  const smoked=structuredClone(action)
  smoked.hits[1].smoke=true
  assert.equal(example(smoked).clips.some(c=>c.replay),false)
})
test('an original creator score reports measured grid offsets separately from accents', t => {
  const p=example(action), base=structuredClone(p), dir=folder(t)
  delete base.creator
  assert.equal(score(dir,base).alignment.bpm,100)
  const a=score(dir,p).alignment
  assert.ok(a.bpm>=138 && a.bpm<=164)
  assert.equal(a.grid.length,2)
  assert.equal(a.grid[0].offsetFrames,0)
  assert.equal(pulseFrames([45,93,117],45),24)
})


import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { render } from '../scripts/render.mjs'

test('4:3 sources export at 1080p60, retaining two approved views and ignoring unapproved replay',
  { skip: process.env.CS2_TEST_FFMPEG !== '1' }, t => {
    const p=example(withLead(action,context,player,1800))
    p.fragmovie=true
    const dir=folder(t), world=join(dir,'world'), shots=storyboard(p)
    mkdirSync(world)
    function video(file,frames,color) {
      mkdirSync(file,{recursive:true})
      execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+color+':s=160x120:r=60',
        '-f','lavfi','-i','sine=frequency=500:sample_rate=48000','-t',String(frames/60),'-c:v','libx264','-c:a','aac',join(file,'video.mp4')])
    }
    for (const c of p.clips.filter(c=>!c.replay)) video(join(dir,c.id),c.frames,'black')
    for (const s of shots) video(join(world,s.id,'take0000'),s.frames+4,'white')
    writeFileSync(join(world,'shots.json'),JSON.stringify(shots))
    writeFileSync(join(world,'approved.json'),JSON.stringify(shots.map(s=>s.id)))
    render(dir,p)
    const timeline=JSON.parse(readFileSync(join(dir,'timeline.json')))
    assert.equal(timeline.frames,p.clips.at(-1).at)
    assert.equal(timeline.clips.length,2)
    assert.ok(timeline.clips.every(c=>c.cameraUsed))
    assert.equal(timeline.music.grid.length,2)
  })
