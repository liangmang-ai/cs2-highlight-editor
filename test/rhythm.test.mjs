import { creatorProfiles } from '../scripts/profiles.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { alignMusic, bassReturn } from '../scripts/music.mjs'
import { cameraTrim, composition, cutReport, previewRhythm, reactionView } from '../scripts/rhythm.mjs'
import { render } from '../scripts/render.mjs'

const creator = {uid:creatorProfiles().find(p => p.editing === 'phrase').uid}
const ffmpeg = {skip:process.env.CS2_TEST_FFMPEG !== '1'}
function temp(t) {
  const dir=mkdtempSync(join(tmpdir(),'cs2-rhythm-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('R13 keeps four shots, reports off-grid finale and separates replay from accents', () => {
  const plan={dropFrame:658, clips:[
    {id:'p1_1',at:0,frames:238,start:119648,reaction:{tick:119854},impacts:[]},
    {id:'p1_2',at:238,frames:743,camera:{frames:60},impacts:[658,818,883,921]},
    {id:'p1_3',at:981,frames:123,optionalReverse:true,replay:true,impacts:[1086]}]}
  const a=previewRhythm(plan)
  assert.equal(a.bpm,160)
  assert.deepEqual(a.grid.map(x=>x.offsetFrames),[0,2.5,0,-7])
  assert.deepEqual(a.accents,[658,921])
  assert.deepEqual(a.phrase,{breakAt:478,pickup:568,returnAt:658,lastImpact:921,replayAt:981})
  assert.deepEqual(a.cuts.map(c=>c.frame),[151,238,298,981])
  assert.deepEqual(cutReport(plan,a).map(c=>c.frame),[238,981])
  assert.equal(composition({...plan,clips:plan.clips.slice(0,-1)}).phrase.replayAt,null)
})

test('a short lead uses shorter breaks and keeps the half-beat AK transfer', () => {
  const a=composition({dropFrame:139,clips:[{impacts:[139,209,239,361]}]})
  assert.equal(a.phrase.breakAt,50)
  assert.equal(a.phrase.pickup,null)
  assert.equal(a.grid[2].nearestHalfFrames,-.125)
  for (const [dropFrame,expected] of [[0,null],[40,null],[96,48],[144,48],[240,48]]) {
    const b=composition({dropFrame,clips:[{impacts:[dropFrame]}]})
    assert.equal(b.phrase.breakAt,expected)
  }
})

test('only extend the proposed reaction across an empty tail up to 12 frames', () => {
  const c={start:119648,frames:238,reaction:{tick:119854}}
  assert.equal(reactionView(c).frames,87)
  for(const patch of [{marks:[{tick:119900}]},{frames:242},{impacts:[235]},{handoff:true}])
    assert.equal(reactionView({...c,...patch}).frames,78)
  assert.equal(reactionView({...c,frames:228}),undefined)
})

test('an approved view can only contract by three frames towards an audible cue', () => {
  const view={at:30,start:800,frames:240,external:{from:40,frames:102,factor:1}}
  const alignment={section:{anchors:[72,169]}}
  assert.deepEqual(cameraTrim(view,alignment),{inFrame:72,outFrame:169,head:2,tail:3})
  assert.equal(cameraTrim(view,{method:'manual'}).head,0)
  assert.equal(cameraTrim(view,{section:{anchors:[69,74,173]}}).tail,0)
  for(const patch of [{impacts:[90]},{marks:[{frame:56}]},{impacts:[40,100]},{outcomeFrame:71}])
    assert.equal(cameraTrim({...view,...patch},alignment).head,0)
  for(const patch of [{replay:true},{handoff:true},{line:{}},{dissolve:4},{segments:[{speed:.5}]}])
    assert.equal(cameraTrim({...view,...patch},alignment),undefined)
  assert.equal(cameraTrim(view,alignment,{from:40,frames:24,factor:1}),undefined)
  assert.equal(cameraTrim(view,alignment,{from:40,frames:96,factor:4}),undefined)
})

test('no implied kick inside the break and no invented music for a manual drop', () => {
  const a=previewRhythm({dropFrame:240,clips:[{at:0,impacts:[240]}]})
  const trim=from=>cameraTrim({at:0,frames:300,external:{from,frames:42,factor:1}},a)
  assert.equal(trim(94).head,0)
  assert.equal(trim(142).head,2)
  assert.equal(trim(46).head,2)
})

test('accept a bass return only after a dip with two supporting pulses', () => {
  const power=new Float64Array(750)
  const peaks=[80,400,480,560].map(bin=>({bin,strength:.95}))
  for(const {bin} of peaks) power.fill(1,bin,bin+12)
  assert.equal(bassReturn(power,peaks,403).step,80)
  assert.equal(bassReturn(power,peaks,418),undefined)
  assert.equal(bassReturn(power.fill(.9,231,396),peaks,400),undefined)
  assert.equal(bassReturn(power,peaks.slice(0,3),400),undefined)
})

test('find a returning kick in actual PCM, leaving ordinary cuts unchanged',ffmpeg,t=>{
  const file=join(temp(t),'pulse.wav')
  const pcm=Buffer.alloc(8*8000*2)
  for(const s of [.4,.8,1.2,3.6,4,4.4,4.8,5.2,5.6,6]) {
    for(let i=0;i<800;i++) pcm.writeInt16LE(Math.round(24000*Math.sin(2*Math.PI*70*i/8000)*
      Math.exp(-i/350)),2*(Math.round(s*8000)+i))
  }
  execFileSync('ffmpeg',['-v','error','-f','s16le','-ar','8000','-ac','1','-i','-',file],{input:pcm})
  const p={dropFrame:120,frames:240,clips:[{impacts:[120,144,168]}]}
  const a=alignMusic(file,{...p,creator})
  assert.ok(Math.abs(a.drop-3.6)<.02)
  assert.equal(a.section.localPeriodMs,400)
  assert.deepEqual(a.section.anchors,[120,144,168])
  assert.deepEqual(alignMusic(file,{...p,fragmovie:true}).section,a.section)
  assert.equal(alignMusic(file,p).section,undefined)
})

test('FFmpeg switches to POV at the trimmed frame without shifting duration or impact',ffmpeg,t=>{
  const dir=temp(t), world=join(dir,'world'), id='p1_1'
  const p={creator,fragmovie:true,fps:60,tickRate:64,mode:'auto',frames:120,limitFrames:240,
    dropFrame:96,clips:[{id,at:0,start:100,end:228,source:0,frames:120,impacts:[96],camera:{frames:50}}]}
  function video(dest,color) {
    mkdirSync(dest,{recursive:true})
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color='+color+':s=160x120:r=60',
      '-f','lavfi','-i','sine=frequency=500:sample_rate=48000','-t','2','-c:v','libx264','-c:a','aac',join(dest,'video.mp4')])
  }
  video(join(dir,id),'black')
  video(join(world,id,'take0000'),'white')
  writeFileSync(join(world,'shots.json'),JSON.stringify([{id,source:0,kind:'orbit',factor:1,frames:50,start:100}]))
  writeFileSync(join(world,'approved.json'),JSON.stringify([id]))
  render(dir,p)
  const report=JSON.parse(readFileSync(join(dir,'timeline.json')))
  assert.equal(report.frames,120)
  assert.equal(report.cover.source,'frame')
  assert.equal(report.music.ending.mode,'fade')
  assert.deepEqual(report.clips[0].impacts,[96])
  assert.deepEqual(report.viewCuts,[{id,frame:48,kind:'pov',trim:2}])
  const y=execFileSync('ffmpeg',['-v','error','-i',join(dir,'highlights.mp4'),'-vf',
    'crop=64:64,scale=1:1','-pix_fmt','gray','-f','rawvideo','-'])
  assert.equal(y.length,120)
  assert.ok(y[47]>170 && y[48]<50,`cut 47/48: ${y[47]}/${y[48]}`)
})

import { audition } from '../scripts/rhythm-preview.mjs'
import { Script } from 'node:vm'

test('offline preview writes a self-contained local listening folder and skips unapproved replay',t=>{
  const dir=join(temp(t),'listen')
  const p={creator,fragmovie:true,fps:60,tickRate:64,frames:180,limitFrames:240,dropFrame:96,
    clips:[{id:'p1_1',at:0,start:100,end:228,source:0,frames:120,impacts:[96],camera:{frames:50}},
      {id:'p1_2',at:120,start:170,end:234,frames:60,optionalReverse:true,replay:true,impacts:[150]}]}
  const timing=audition(p,dir)
  assert.equal(timing.phrase.replayAt,null)
  assert.deepEqual(timing.grid.map(g=>g.frame),[96])
  assert.equal(readFileSync(join(dir,'score.wav')).length,44+120*800*4)
  const page=readFileSync(join(dir,'index.html'),'utf8')
  assert.ok(page.includes('score.wav') && !/https?:/.test(page))
  new Script(page.split('<script>')[1].split('</script>')[0])
  assert.throws(()=>audition(p,dir),/EEXIST/)
  assert.throws(()=>audition({...p,creator:null},dir),/creator plan/)
})
