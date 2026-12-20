import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyRails } from '../scripts/world.mjs'
import { musicEnding } from '../scripts/dynamics.mjs'
import { cover } from '../scripts/cover.mjs'
import { render } from '../scripts/render.mjs'
import { fitPhrase } from '../scripts/phrase-fit.mjs'

const media = {skip:process.env.CS2_TEST_FFMPEG !== '1'}
const ff = (...args) => execFileSync('ffmpeg',['-v','error','-nostdin',...args])

test('side view follows either flank with a 45 degree midpoint and identical source clock',()=>{
  const shot = {id:'p1_1',command:'agy_world_orbit 540 -30 10',start:90,end:207,factor:1}
  const spec = {from:[100,100,45],to:[500,100,55],side:'left',distance:300}
  const get = params => applyRails([shot],{p1_1:{...spec,...params}})[0]
  assert.deepEqual(get(), {...shot, command:'agy_world_rail 540 200 400 350 400 400 350 300 100 50 75 75'})
  assert.equal(get({side:'right'}).command,'agy_world_rail 540 200 -200 350 400 -200 350 300 100 50 75 75')
  for (const bad of [{side:'back'},{pitch:90},{distance:0},{fov:120},{to:spec.from},{from:[1,2]},{yaw:0}])
    assert.throws(()=>get(bad),/rail/)
})

const plan = {frames:1794, dropFrame:1067, clips:[
  {impacts:[1067,1087,1139,1189,1222]}, {replay:true,impacts:[1405,1448,1538,1628,1698]}]}
const cue = {frames:1794,endFrame:1739,beatMs:375}

test('single-round fixture preserves the real burst and leaves space after the replay',()=>{
  const [sheet]=JSON.parse(readFileSync(new URL('../references/round-phrase.json',import.meta.url)))
  const fit=fitPhrase(sheet)
  assert.equal(fit.frames,1794)
  assert.deepEqual(fit.edits.slice(-2).map(e=>e.hits.map(h=>h.output)),plan.clips.map(c=>c.impacts))
  assert.equal(fit.end,29.9)
  assert.ok(fit.worstFrames<1)
  assert.equal(musicEnding(plan).info.fromFrame,1703)
  assert.equal(musicEnding(plan,cue).info.mode,'beat-decay')
  for(const patch of [{frames:1793},{endFrame:1688},{endFrame:1790},{beatMs:0},{beatMs:'375'}, {extra:1}])
    assert.throws(()=>musicEnding(plan,{...cue,...patch}))
  assert.throws(()=>musicEnding({...plan,clips:[{outcomeFrame:1737}]},cue))
})

test('music holds through the shot, echoes only the isolated beat, rejects the next lyric and fades to black',media,()=>{
  const samples = plan.frames*800
  const input=Buffer.alloc(samples*4)
  for (let i=0;i<samples;i++) {
    // Distinct markers before the last beat, during it and after the clean boundary.
    const t=i/48000
    const level = (t>=28.26 && t<28.36) || (t>=28.72 && t<28.79) || t>=29 ? .4 : 0
    input.writeFloatLE(level*Math.sin(2*Math.PI*700*t),i*4)
  }
  const mix=cue=>execFileSync('ffmpeg',['-v','error','-f','f32le','-ac','1','-ar','48000','-i','-',
    '-filter_complex',musicEnding(plan,cue).filter,'-f','f32le','-'],{input,maxBuffer:input.length+4096})
  const peak=(pcm,time)=>{
    let max=0
    for(let i=0;i<1200;i++) max=Math.max(max,Math.abs(pcm.readFloatLE(4*(Math.round(time*48000)+i))))
    return max
  }
  const wet=mix(cue), dry=mix()
  assert.equal(wet.length,input.length)
  assert.equal(dry.length,input.length)
  assert.ok(peak(dry,28.3)>.39 && peak(dry,29.12)>.1 && peak(dry,29.875)<.001)
  assert.ok(peak(wet,28.3)>.39 && peak(wet,28.66)<.0001)
  const a=peak(wet,29.11), b=peak(wet,29.49)
  assert.ok(a>.1 && b>.03 && b<a)
  assert.ok(peak(wet,29.01)<.001 && peak(wet,29.875)<.001)
})

test('poster and fallback embed real JPEG art without a new frame or re-encoded sound',media,t=>{
  const dir=mkdtempSync(join(tmpdir(),'cs2-art-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const movie=join(dir,'cut.mp4')
  ff('-f','lavfi','-i','testsrc2=s=320x180:r=60:d=1,fade=in:n=12,fade=out:s=48:n=12',
    '-f','lavfi','-i','sine=d=1','-c:v','libx264','-c:a','aac',movie)
  const streams=file=>ff('-i',file,'-map','0:V:0','-map','0:a:0','-c','copy','-f','streamhash','-')
  const auto=join(dir,'auto'), art=join(dir,'art')
  const picked=cover(movie,auto)
  assert.ok(picked.second>=.2 && picked.second<.8)
  assert.throws(()=>cover(movie,auto))
  const given=cover(join(auto,'highlights.mp4'),art,join(auto,'cover.jpg'))
  assert.equal(given.source,'poster')
  const original=streams(movie)
  for(const path of [auto,art]){
    const out=join(path,'highlights.mp4')
    assert.deepEqual(streams(out),original)
    assert.deepEqual(ff('-i',out,'-map','0:v:1','-c','copy','-f','image2pipe','-'),readFileSync(join(path,'cover.jpg')))
  }
})

test('a project can deliver a reviewed music ending, poster and replay subtitles together',media,t=>{
  const dir=mkdtempSync(join(tmpdir(),'cs2-package-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const clips=[{id:'p1_1',frames:60,at:0,impacts:[25]},
    {id:'p1_2',frames:60,at:60,impacts:[66],replay:true}]
  for(const clip of clips){
    mkdirSync(join(dir,clip.id))
    ff('-f','lavfi','-i','color=black:s=160x90:r=60:d=1','-f','lavfi','-i','sine=d=1',
      '-c:v','libx264','-c:a','aac',join(dir,clip.id,'main.mp4'))
  }
  const path=join(dir,'music.wav')
  ff('-f','lavfi','-i','sine=f=750:d=4',path)
  ff('-f','lavfi','-i','color=red:s=320x180','-frames:v','1',join(dir,'poster.png'))
  writeFileSync(join(dir,'music-ending.json'),JSON.stringify({frames:120,endFrame:90,beatMs:250}))
  render(dir,{fragmovie:true,clips,frames:120,dropFrame:25},{path,drop:1})
  const out=join(dir,'highlights.mp4')
  const report=JSON.parse(readFileSync(join(dir,'timeline.json')))
  assert.equal(report.cover.source,'poster')
  assert.equal(report.music.ending.mode,'beat-decay')
  assert.equal(report.frames,120)
  assert.match(ff('-i',out,'-map','0:s:0','-f','srt','-').toString(),/REPLAY/)
  assert.ok(ff('-i',out,'-map','0:a','-ar','48000','-ac','2','-f','s16le','-').length>=120*800*4)
})
