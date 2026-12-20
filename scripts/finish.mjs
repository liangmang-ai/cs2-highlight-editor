import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editTimeline } from './timeline.mjs'

// Camera takes are inert until their contact sheets have been inspected.
export function finish(dir,source,custom) {
  const plan=structuredClone(source)
  const root=join(dir,'world')
  const read=file=>JSON.parse(readFileSync(join(root,file),'utf8'))
  const shots=existsSync(join(root,'shots.json'))?read('shots.json'):[]
  const ok=shots.length?read('approved.json'):[]
  if (!Array.isArray(ok) || ok.some(id=>!shots.some(s=>s.id===id))) throw Error('Unknown camera approval')
  const edit=structuredClone(custom??{clips:{}})
  edit.clips??={}
  if(new Set(shots.map(s=>s.id)).size!==shots.length) throw Error('Duplicate camera take')
  for(const s of shots.filter(s=>ok.includes(s.id) && s.kind!=='bridge')){
    const c=plan.clips.find(c=>c.id===s.id)
    if(!c || c.source!==s.source || !/^p\d+_\d+$/.test(c.id)) throw Error('Camera plan mismatch')
    if(s.kind==='orbit' && c.camera?.frames===s.frames && c.start===s.start) c.orbit=true
    else if(s.kind==='cutaway' && Number.isSafeInteger(s.from) && Number.isSafeInteger(s.frames)
      && s.from>=0 && s.frames>0 && s.frames+s.from<=c.frames && Math.abs((s.start-c.start)*60/64-s.from)<1)
      c.cutaway=true
    else if(s.kind==='line' && c.impacts.length===1 && s.from===c.impacts[0]-c.at-13 && s.frames===24 &&
      s.tick>=c.start && s.tick<c.end){
      if(edit.clips[c.id]?.speeds) throw Error('Conflicting speed edit for '+c.id)
      c.line={from:s.from,frames:96}
      edit.clips[c.id]={...edit.clips[c.id],speeds:[{from:s.from,to:s.from+24,speed:.25}]}
    } else throw Error('Stale camera take: '+s.id)
    if(c.orbit || c.cutaway){
      const factor=s.factor??1, from=s.from??0
      if(![1,2,3,4].includes(factor) || edit.clips[c.id]?.speeds) throw Error('Conflicting camera speed')
      c.external={from,frames:s.frames*factor,factor}
      if(factor>1) edit.clips[c.id]={...edit.clips[c.id],speeds:[{from,to:from+s.frames,speed:1/factor}]}
    }
    if(editTimeline(plan,edit).frames>plan.limitFrames) throw Error('Shorten the cut or omit the line take')
  }
  for (const s of shots.filter(s=>ok.includes(s.id) && s.kind==='bridge')) {
    const c=plan.clips.find(c=>c.id===s.owner)
    if (!c || c.source!==s.source || c.slot!==s.slot || c.replay || c.line || c.handoff ||
        !/^p\d+_\d+$/.test(s.id) || plan.clips.some(x=>x.id===s.id) || s.factor!==1 ||
        ![s.start,s.from,s.frames].every(Number.isSafeInteger) || s.from<0 || s.frames<24 ||
        s.from+s.frames>c.frames || Math.abs((s.start-c.start)*60/64-s.from)>=1 ||
        edit.clips[c.id]?.speeds?.some(v=>v.from<s.from+s.frames)) throw Error('Invalid camera insert '+s.id)
    const protect=[...c.impacts.map(t=>t-c.at),...(c.marks??[]).filter(m=>['fire','bomb_planted','last-teammate'].includes(m.kind)).map(m=>Math.round((m.tick-c.start)*60/64))]
    if (protect.some(f=>f>=s.from-18 && f<s.from+s.frames+18) ||
        [...(c.inserts??[]),c.external].some(v=>v && v.from<s.from+s.frames && s.from<v.from+v.frames))
      throw Error('Camera insert overlaps protected action or view '+s.id)
    ;(c.inserts??=[]).push({id:s.id,role:s.role,from:s.from,frames:s.frames,factor:1})
  }
  return {plan,edit:ok.length?edit:custom}
}

// Optional artist-placed tracer in normalized screen coordinates. Store the
// path separately from demo events. A narrowing trail suggests perspective.
export function tracer(dir,c) {
  const file=join(dir,'world',c.id+'.trace.json')
  if(!existsSync(file)) return
  const {start,end,a,b}=JSON.parse(readFileSync(file,'utf8'))
  if(![start,end].every(Number.isSafeInteger) || start<0 || start>=end || end>=c.line.frames ||
    ![a,b].every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1))) throw Error('Invalid tracer')
  const dx=1920*(b[0]-a[0]),dy=1080*(b[1]-a[1])
  const d=Math.hypot(dx,dy)
  if(d<50) throw Error('Short tracer')
  const w=320,h=320
  const raw=Buffer.alloc(w*h*4*(end-start+1))
  for(let i=0;i<=end-start;i++){
    const t=i/(end-start), scale=1.55-1.14*t
    for(let y=-160;y<160;y++) for(let x=-160;x<160;x++){
      const u=(x*dx+y*dy)/d/scale,v=(-x*dy+y*dx)/d/scale
      const glow=Math.exp(-Math.abs(v)/6-Math.abs(u)/45)
      const streak=u<0?Math.exp(u/53-v*v/6):0
      const core=Math.max(0,1-(u/14)**2-(v/4.2)**2)
      const k=4*(i*w*h+(y+160)*w+x+160)
      raw[k]=255;raw[k+1]=Math.min(255,105+120*streak+155*core)
      raw[k+2]=Math.min(255,25+70*streak+230*core)
      raw[k+3]=Math.min(255,160*glow+255*streak+480*core)
    }
  }
  const path=join(dir,'world',c.id+'.rgba')
  writeFileSync(path,raw)
  const at=c.line.from+start
  const pos=(v,delta)=>v-160+'+('+delta+')*(n-'+(at+1)+')/'+(end-start)
  return {path,at,x:pos(a[0]*1920,dx),y:pos(a[1]*1080,dy),length:end-start+1}
}
