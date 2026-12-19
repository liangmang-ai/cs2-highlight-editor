import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Compose against the conformed picture. Frame positions include all ramps.
export function score(dir, plan) {
  const {frames, dropFrame:drop} = plan
  const hits = [...new Set(plan.clips.filter(c=>!c.replay).flatMap(c=>c.impacts))].sort((a,b)=>a-b)
  const last = hits.at(-1) ?? drop
  const flight = plan.clips.find(c=>c.line)
  const silence = flight && flight.at + flight.line.from
  const strike = flight?.impacts[0]
  const rate=48000, length=frames*800, beat=36, tau=Math.PI*2
  const pcm=new Float32Array(length*2)
  let seed=52
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1)
  function note(at,duration,pan,fn){
    const start=Math.round(at*800), n=Math.round(duration*800)
    for(let i=Math.max(0,-start);i<n && start+i<length;i++){
      const v=fn(i/rate,i/n)*Math.min(1,(n-i)/240,i/24)
      const k=(start+i)*2
      pcm[k]+=v*(1-pan)
      pcm[k+1]+=v*(1+pan)
    }
  }
  const hz=n=>440*2**((n-69)/12), sin=Math.sin
  // Layered intervals and independently detuned voices, with slow bow changes.
  function strings(at,dur,pitch,amp) {
    const f=hz(pitch)
    for (const detune of [-1,1]) note(at,dur,detune*.6,(t,u)=>{
      const x=tau*f*(1+detune*.003)*t+.18*sin(t*29+detune)
      const a=sin(x)
      return amp*Math.min(1,u*8,(1-u)*4)*(.85+.15*sin(5*t))*
        (a+.41*sin(x*2)+.28*sin(x*3)+.14*sin(x*4)+.08*sin(x*7))
    })
  }
  function brass(at,pitch,amp,duration){
    for(const pan of [-.45,.45]) note(at,duration,pan,(t,u)=>{
      const x=tau*hz(pitch)*(1+.009*pan)*(t+.0025*Math.exp(-25*t))
      const env=Math.min(1,45*t)*(1-u)**1.6
      return amp*env*Math.tanh(1.7*sin(x+env*1.1*sin(2*x))+.6*sin(x*1.5))
    })
  }
  function drum(at,gain) {
    note(at,52,0,t=>gain*((sin(tau*(45*t+1.7*(1-Math.exp(-65*t))))+.32*sin(tau*73*t))*Math.exp(-6*t)+.3*noise()*Math.exp(-110*t)))
    for(const p of [-.65,.65]) note(at+1,42,p,t=>gain*.28*sin(tau*((90+p*6)*t+.44*(1-Math.exp(-45*t))))*Math.exp(-9*t))
  }
  function air(at,dur,amp) {
    for(const p of [-.7,.7]) {
      let low=0
      note(at,dur,p,(t,u)=>{
        low+= (.045+.26*u)*(noise()-low)
        return amp*u**3*(low+.06*sin(tau*(90*t+120*t*u*u)))
      })
    }
  }
  const roots=[26,22,29,24,26,22,19,21]
  const finale=plan.clips.findLast(c=>c.round!==plan.clips.at(-1).round)?.at ?? last-380
  const climax=Math.max(drop,Math.min(last-180,finale+96))
  strings(0,drop+55,38,.106)
  strings(0,drop+32,57,.043)
  brass(2,26,.35,Math.min(drop,145))
  air(drop-104,104,.85)
  for(let n=0;drop+n*beat<last;n++){
    const at=drop+n*beat, bar=Math.floor(n/4), root=roots[bar%8]
    const full=at>=climax
    if(n%4===0){
      const minor=[26,19,21].includes(root)
      strings(at-12,176,root+12,.079)
      strings(at-12,176,root+19,.052)
      strings(at,160,root+(minor?27:28),.035)
      if(full || bar%2===0) brass(at,root,.25,92)
      if(full) strings(at,154,root+36,.052)
    }
    for(let j=0;j<(full?4:2);j++){
      const time=at+j*beat/(full?4:2)
      const pitch=root+12+[0,7,12,7,0,7,12,19][(n*2+j)%8]
      note(time,full?12:21,j%2?.36:-.36,(t,u)=>{
        const x=tau*hz(pitch)*t
        return .19*Math.min(1,t*85)*(1-u)**2*(sin(x)+.38*sin(2*x)+.23*sin(3*x))
      })
    }
    if(!hits.some(h=>Math.abs(h-at)<8) && (n%2===0 || full)) drum(at,.58)
    if(n%4===2 || full && n%2===1) {
      let low=0
      note(at,24,0,t=>{
        low+=.34*(noise()-low)
        return (.55*low+.28*sin(tau*172*t))*Math.exp(-11*t)
      })
    }
  }
  // A small stereo room with unequal taps keeps the centre clear for gunfire.
  for(const [delay,gain] of [[.113,.21],[.179,.15],[.281,.105]]){
    const skip=Math.round(delay*rate)*2
    for(let k=skip;k<pcm.length;k++) pcm[k]+=gain*pcm[(k-skip)^1]
  }
  if(flight) {
    for(let i=Math.max(0,(silence-25)*800);i<strike*800;i++){
      const gain=Math.max(0,(silence-i/800)/25)
      pcm[2*i]*=gain
      pcm[2*i+1]*=gain
    }
    air(strike-22,22,.6)
  }
  for(const c of plan.clips) if(c.at>0 && !c.replay && c!==flight) air(c.at-19,19,.36)
  for(const f of new Set([drop,...hits])){
    drum(f,.92)
    if(f===drop || f===strike || f===last) {
      brass(f,26,.48,114)
      brass(f,38,.22,84)
      note(f,100,0,t=>.42*sin(tau*(34*t+.8*(1-Math.exp(-8*t))))*Math.exp(-2.4*t))
    }
  }
  const buf=Buffer.alloc(44+length*4)
  buf.write('RIFF');buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8)
  for(const [i,n] of [[16,16],[24,rate],[28,rate*4],[40,length*4]]) buf.writeUInt32LE(n,i)
  for(const [i,n] of [[20,1],[22,2],[32,4],[34,16]]) buf.writeUInt16LE(n,i)
  buf.write('data',36)
  pcm.forEach((v,i)=>buf.writeInt16LE(Math.round(30500*Math.tanh(v*1.25)),44+i*2))
  const path=join(dir,'score.wav')
  writeFileSync(path,buf)
  return {path,alignment:{method:'original-score',bpm:100,drop:drop/60,matches:hits.map(frame=>({frame,onset:frame/60,errorMs:0}))}}
}
