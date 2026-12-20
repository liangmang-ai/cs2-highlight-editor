import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import parser from '@laihoe/demoparser2'
import { capture, gamePatch } from './record.mjs'

// A version mismatch is inconclusive until this particular file is played.
// Never whitelist an entire patch family based on a single match.
export function sourceStamp(path, version, map, client) {
  const real = realpathSync(path)
  const {size,mtimeMs} = statSync(real)
  return {path:real,size,mtimeMs,version:String(version),map,client:String(client)}
}

export function reviewedTrial(folder, source, client) {
  if (!folder) return false
  const report=join(folder,'trial.json')
  if (!existsSync(report)) return false
  const trial=JSON.parse(readFileSync(report,'utf8').replace(/^\uFEFF/,''))
  const current=sourceStamp(source.path,source.version,source.map,client)
  return trial.reviewed===true && trial.captured===true &&
    Object.keys(current).every(k=>trial.source?.[k]===current[k]) &&
    ['audio.wav','video.mp4'].every(file=>{
      const f=join(folder,'p1_1','take0000',file)
      return existsSync(f) && statSync(f).size===trial.bytes?.[file] && statSync(f).size>1024
    })
}

export function trialWindow(plan) {
  if (plan.selected?.length!==1 || plan.sources.length!==1 || !/^[1-9]\d{16}$/.test(plan.player))
    throw Error('Use one locked round with a single player for the short trial.')
  const play=plan.selected[0]
  const hit=play.hits.find((h,i)=>play.hits[i+1]?.tick-h.tick<=64) ?? play.hits[0]
  const c=plan.clips.find(c=>!c.replay && c.start<=hit?.tick && c.end>hit?.tick)
  if (!c || !Number.isSafeInteger(c.slot) || c.slot<1) throw Error('No testable POV')
  const start=Math.max(c.start,hit.tick-86)
  const end=Math.min(c.end,start+177)
  if (![start,end].every(Number.isSafeInteger) || start<65 || end-start<64 || hit.tick>=end)
    throw Error('Insufficient lead for a short trial')
  return {id:'p1_1',source:0,slot:c.slot,start,end}
}

// Explicitly requested, bounded source interval. No fallback to other matches.
export async function trial(planDir,args) {
  if(!args.cs2 || !args.hlae) throw Error('Short trial needs both --cs2 and --hlae.')
  const plan=JSON.parse(readFileSync(join(planDir,'plan.json'),'utf8'))
  const clip=trialWindow(plan)
  const source=plan.sources[0]
  const header=parser.parseHeader(source.path)
  if(header.map_name!==source.map || String(header.patch_version)!==String(source.version))
    throw Error('Source changed since planning.')
  const stamp=sourceStamp(source.path,source.version,source.map,gamePatch(args.cs2))
  const dir=resolve(args.out ?? join(planDir,'trial'))
  mkdirSync(dir)
  await capture(dir,{sources:[source],clips:[clip]},args)
  const bytes={}
  for(const file of ['video.mp4','audio.wav']){
    const path=join(dir,clip.id,'take0000',file)
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path])).streams[0]
    if(stream?.codec_type!==(file==='video.mp4'?'video':'audio') ||
      !(Math.abs(Number(stream?.duration)-(clip.end-clip.start)/64)<.12))
      throw Error('Trial duration or type mismatch: '+file)
    bytes[file]=statSync(path).size
  }
  writeFileSync(join(dir,'trial.json'),JSON.stringify({source:stamp,clip,bytes,captured:true,reviewed:false},null,2)+'\n',{flag:'wx'})
  console.log('Review target, sound and display before marking trial.json reviewed. Trial folder:',dir)
}
