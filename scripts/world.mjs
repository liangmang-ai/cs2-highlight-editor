import parser from '@laihoe/demoparser2'
import { capture, gamePatch } from './record.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'

// A camera axis through the victim, never a claim of measured projectile motion.
export function axis(events, player, tick) {
  const at = events.filter(e => e.tick === tick)
  const shots = at.filter(e => e.event_name === 'fire_bullets' && e.user_steamid === player)
  const deaths = at.filter(e => e.event_name === 'player_death' && e.attacker_steamid === player)
  const [s] = shots, [v] = deaths
  if (shots.length !== 1 || deaths.length !== 1 || !v.headshot || v.thrusmoke || v.penetrated || v.attackerblind) return
  const a = [s.origin_x,s.origin_y,s.origin_z], b = [v.user_X,v.user_Y,v.user_Z+63]
  const [x,y,z] = b.map((n,i)=>n-a[i])
  const d = Math.hypot(x,y)
  const r = Math.PI/180
  if (!(d>=320 && d<=4000 && Math.abs(z)<d/2 &&
    Math.hypot(x-d*Math.cos(s.angles_y*r),y-d*Math.sin(s.angles_y*r),z+d*Math.tan(s.angles_x*r))<32)) return
  return [...a,...b].map(n=>Math.round(n*100)/100)
}

export function storyboard(plan) {
  const shots=[]
  const clips=plan.clips.filter(c=>!c.replay && !c.handoff)
  const intro=clips.find(c=>c.camera && c.camera.frames>=30)
  if (intro) shots.push({id:intro.id,kind:'orbit',source:intro.source,slot:intro.slot,
    start:intro.start,end:intro.start+Math.ceil(intro.camera.frames*64/60)+3,
    frames:intro.camera.frames,command:'agy_world_orbit '+intro.camera.frames*5+' -38 14 112 51 14 1'})
  let budget = (plan.limitFrames ?? plan.frames) - plan.frames
  const events=new Map()
  for(const c of clips) {
    if (budget < 72) break
    if (c===intro || c.impacts.length!==1 || !['duel','scope'].includes(c.treatment)) continue
    const h=plan.selected[Number(c.id.split('_')[0].slice(1))-1]?.hits.find(h=>h.tick>=c.start && h.tick<c.end)
    if(!h?.headshot || h.smoke || h.blind || h.penetrated || h.tick-c.start<24 || c.end-h.tick<18) continue
    if(!events.has(c.source)) events.set(c.source,parser.parseEvents(plan.sources[c.source].path,
      ['fire_bullets','player_death'],['X','Y','Z']))
    const line=axis(events.get(c.source),plan.player,h.tick)
    if(!line) continue
    shots.push({id:c.id,kind:'line',source:c.source,slot:c.slot,start:h.tick-14,end:h.tick+16,
      tick:h.tick,from:c.impacts[0]-c.at-13,frames:24,command:'agy_world_line 85 '+line.join(' ')+' 1'})
    budget -= 72
    break
  }
  // Spend time only on the approach and release, never stretch a transfer.
  function speed(frames, maximum) {
    const factor = Math.min(maximum, 1 + Math.floor(Math.max(0,budget)/frames))
    budget -= (factor-1)*frames
    return factor
  }
  if (intro) shots[0].factor = speed(intro.camera.frames,3)
  function insert(c,from,frames,maximum,pose) {
    if (!c || frames<24 || shots.some(s=>s.id===c.id)) return
    const start=c.start+Math.round(from*64/60)
    const end=start+Math.ceil(frames*64/60)+3
    if(shots.some(s=>s.source===c.source && s.start<end+2 && s.end>start-2)) return
    shots.push({id:c.id,source:c.source,slot:c.slot,kind:'cutaway',start,end,from,frames,
      factor:speed(frames,maximum),command:'agy_world_orbit '+frames*5+' '+pose})
  }
  const end=clips.at(-1)
  if(end && end===plan.clips.at(-1) && end.impacts.length && !end.outcome) {
    const from=end.impacts.at(-1)-end.at+20
    insert(end,from,end.frames-from,4,'6 76 55 149 -12 17')
  }
  for (const [intent,pose,cap,factor] of [['flash','-53 3 90 55 -19 2',80,1],['low-hp','60 14 92 45 10 2',47,2]]) {
    const c=clips.find(c=>c.treatment===intent)
    if (!c) continue
    const fire=c.marks?.find(m=>m.kind==='fire')?.tick
    const lead=Math.floor(((fire??c.end)-c.start)*60/64)-20
    insert(c,0,Math.min(lead,cap,c.frames-20),factor,pose)
  }
  return shots
}

export async function film(dir,plan,args) {
  const shots=storyboard(plan)
  const dest=join(dir,'world')
  mkdirSync(dest,{recursive:true})
  writeFileSync(join(dest,'shots.json'),JSON.stringify(shots,null,2),{flag:'wx'})
  if(!shots.length) return console.warn('No eligible world camera. Review POV.')
  if(!/^[1-9]\d{16}$/.test(plan.player)) throw Error('Invalid target')
  const patch=gamePatch(args.cs2)
  for(const c of shots) if(String(plan.sources[c.source].version)!==patch || !/^p\d+_\d+$/.test(c.id)
      || ![c.start,c.end,c.frames].every(Number.isSafeInteger)) throw Error('Invalid world take')
  await capture(dest,{sources:plan.sources,clips:shots.map(c=>({...c,target:plan.player}))},args)
  for(const c of shots) {
    const folder=join(dest,c.id)
    const videos=readdirSync(folder,{recursive:true}).filter(f=>f.endsWith('.mp4'))
    if(videos.length!==1) throw Error('Check take '+folder)
    execFileSync('ffmpeg',['-v','error','-n','-i',join(folder,videos[0]),'-vf',
      'fps=24,scale=384:216,tile=5x6','-frames:v','1',join(dest,c.id+'.jpg')])
  }
  console.log('Review world/*.jpg. Put accepted IDs in world/approved.json, then --render.')
}
