import { usesPhraseTiming } from './profiles.mjs'
import { reviewedTrial } from './playback.mjs'
import { reactionView } from './rhythm.mjs'
import parser from '@laihoe/demoparser2'
import { capture, gamePatch } from './record.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync, readFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'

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
  const study = usesPhraseTiming(plan)
  const intro=clips.find(c=>c.camera && c.camera.frames>=30)
  if (intro) shots.push({id:intro.id,kind:'orbit',source:intro.source,slot:intro.slot,
    start:intro.start,end:intro.start+Math.ceil(intro.camera.frames*64/60)+3,
    frames:intro.camera.frames,command:'agy_world_orbit '+intro.camera.frames*5+(study ? ' -58 -12 100 66 5 1' : ' -38 14 112 51 14 1')})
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
  // Unused time is not a reason to slow the opening run. Hold a portrait
  // only after reviewing the actual take, not on every walk to a site.
  function speed(frames, maximum) {
    const factor = Math.min(maximum, 1 + Math.floor(Math.max(0,budget)/frames))
    budget -= (factor-1)*frames
    return factor
  }
  if (intro) shots[0].factor = 1
  function insert(c,from,frames,maximum,pose) {
    if (!c || frames<24 || shots.some(s=>s.id===c.id)) return
    const start=c.start+Math.round(from*64/60)
    const end=start+Math.ceil(frames*64/60)+3
    if(shots.some(s=>s.source===c.source && s.start<end+2 && s.end>start-2)) return
    shots.push({id:c.id,source:c.source,slot:c.slot,kind:'cutaway',start,end,from,frames,
      factor:speed(frames,maximum),command:'agy_world_orbit '+frames*5+' '+pose})
  }
  if (study) for (const c of clips) {
    const view=c.reaction
    if (!view || !/^[1-9]\d{16}$/.test(view.target) || !Number.isInteger(view.slot) || view.slot<1) continue
    const window=reactionView(c)
    if (!window) continue
    const {from,frames}=window
    insert(c,from,frames,1,'-56 -35 132 101 23 12')
    const take=shots.find(s=>s.id===c.id && s.kind==='cutaway' && s.from===from)
    if(take) { take.subject=view.target; take.slot=view.slot }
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
  // A clutch can span more than one camera window within a single POV take.
  // Keep the original source clock. These optional inserts never retime a shot.
  if (study && plan.selected?.length===1 && plan.selected[0].converted) {
    let seq=plan.clips.length
    for (const c of clips) {
      const at=kind=>{const m=c.marks?.find(m=>m.kind===kind);return m && Math.round((m.tick-c.start)*60/64)}
      const protect=[...c.impacts.map(x=>x-c.at),...(c.marks??[]).filter(m=>['fire','bomb_planted','last-teammate'].includes(m.kind)).map(m=>Math.round((m.tick-c.start)*60/64))]
      function bridge(from,frames,pose,role){
        if (!Number.isInteger(from)||from<0||frames<36||from+frames>c.frames||
            protect.some(x=>x>=from-18 && x<from+frames+18)) return
        const start=c.start+Math.round(from*64/60)
        const end=start+Math.ceil(frames*64/60)+3
        if(shots.some(s=>s.source===c.source && s.start<end+2 && s.end>start-2)) return
        shots.push({id:'p1_'+(++seq),owner:c.id,source:c.source,slot:c.slot,kind:'bridge',role,start,end,from,frames,
          factor:1,command:'agy_world_orbit '+frames*5+' '+pose})
      }
      const plant=at('bomb_planted'), flash=at('throw-flashbang')
      if(c===clips[0] && at('last-teammate')>=96) bridge(0,74,'-32 -8 92 61 16 1','entry')
      if(plant>=180) bridge(plant-164,132,'-66 4 74 57 8 -17','plant')
      if(flash!==undefined) bridge(flash+18,136,'-84 -15 78 55 11 4','retake')
    }
  }
  return shots
}

// Team centre at chest height, from the first and last frames of a short run.
// Aim at the midpoint and travel half the distance, leaving space ahead.
function sideRail(spec) {
  const { from, to, side, distance, pitch = 45, fov = 75 } = spec
  if (Object.keys(spec).some(k => !['from','to','side','distance','pitch','fov'].includes(k)) ||
      ![from,to].every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) ||
      !['left','right'].includes(side) || !Number.isFinite(distance) || distance < 8 ||
      !Number.isFinite(fov) || !Number.isFinite(pitch) || pitch <= 0 || pitch >= 90) throw Error('Invalid side rail')
  const [dx,dy] = [to[0]-from[0], to[1]-from[1]]
  const length = Math.hypot(dx,dy)
  if (length < 1) throw Error('Use a fixed rail for a stationary group')
  const [x,y,z] = from.map((v,i) => (v+to[i])/2)
  const offset = (side === 'left' ? distance : -distance) / length
  const height = z + distance * Math.tan(pitch * Math.PI / 180)
  const camera = t => [x-dy*offset+dx*t, y+dx*offset+dy*t, height]
  return [...camera(-.25), ...camera(.25), x,y,z].map(n=>Math.round(n*100)/100).concat(fov,fov)
}

// Only substitute a camera path on a previously planned orbit. Timing, source,
// owner and all protected actions remain governed by the original storyboard.
export function applyRails(shots, rails) {
  if (!rails || typeof rails !== 'object' || Array.isArray(rails)) throw Error('Invalid world-rails.json')
  const byId = new Map(shots.map(shot => [shot.id, shot]))
  for (const id of Object.keys(rails)) {
    if (!byId.get(id)?.command?.startsWith('agy_world_orbit ')) throw Error('Not an orbit: '+id)
  }
  return shots.map(shot => {
    if (!Object.hasOwn(rails, shot.id)) return shot
    const spec = rails[shot.id]
    const row = spec && typeof spec === 'object' && !Array.isArray(spec) ? sideRail(spec) : spec
    const fail = () => { throw Error('Invalid rail for '+shot.id) }
    if (!Array.isArray(row) || row.length !== 11 ||
        !row.every(x => Number.isFinite(x) && Math.abs(x) < 1e7 && !String(x).includes('e'))) fail()
    const [x, y, , tx, ty, , ax, ay, , f0, f1] = row
    const dx = tx - x, dy = ty - y
    const u = Math.max(0, Math.min(1, ((ax-x)*dx + (ay-y)*dy) / (dx*dx + dy*dy || 1)))
    if (Math.hypot(ax-x-u*dx, ay-y-u*dy) < 8 || Math.min(f0,f1)<20 || Math.max(f0,f1)>110) fail()
    const frames = Number(shot.command.split(' ')[1])
    if (!Number.isSafeInteger(frames) || frames < 2) fail()
    return { ...shot, command: ['agy_world_rail', frames, ...row].join(' ') }
  })
}

export async function film(dir,plan,args) {
  const patch=gamePatch(args.cs2)
  for (const source of plan.sources.filter((s,i)=>plan.clips.some(c=>c.source===i))) {
    const header=parser.parseHeader(source.path)
    if (String(header.patch_version)!==String(source.version) || header.map_name!==source.map ||
        (String(source.version)!==patch && !reviewedTrial(args['verified-trial'],source,patch)))
      throw Error('Unverified world source or game version. Kept original plan.')
  }
  const path=join(dir,'world-rails.json')
  const shots=applyRails(storyboard(plan),existsSync(path) ?
    JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')) : {})
  for(const c of shots) if(!/^p\d+_\d+$/.test(c.id)
      || ![c.start,c.end,c.frames].every(Number.isSafeInteger)) throw Error('Invalid world take or unverified game patch')
  const dest=join(dir,'world')
  mkdirSync(dest,{recursive:true})
  writeFileSync(join(dest,'shots.json'),JSON.stringify(shots,null,2),{flag:'wx'})
  if(!shots.length) return console.warn('No eligible world camera. Review POV.')
  if(!/^[1-9]\d{16}$/.test(plan.player)) throw Error('Invalid target')
  await capture(dest,{sources:plan.sources,clips:shots.map(c=>({...c,target:c.subject??plan.player}))},args)
  for(const c of shots) {
    const folder=join(dest,c.id)
    const videos=readdirSync(folder,{recursive:true}).filter(f=>f.endsWith('.mp4'))
    if(videos.length!==1) throw Error('Check take '+folder)
    execFileSync('ffmpeg',['-v','error','-n','-i',join(folder,videos[0]),'-vf',
      'fps=60,trim=end_frame='+c.frames+',scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,tile=5x6','-q:v','3',join(dest,c.id+'-%03d.jpg')])
  }
  console.log('Review world/*.jpg. Put accepted IDs in world/approved.json, then --render.')
}
