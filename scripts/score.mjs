import { usesPhraseTiming } from './profiles.mjs'
import { composition } from './rhythm.mjs'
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
  const study=usesPhraseTiming(plan)
  const timing=study ? composition(plan) : null
  const rate=48000, length=frames*800, beat=timing?.pulseFrames ?? 36, tau=Math.PI*2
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
  const stop = timing?.phrase.breakAt ?? drop
  const pressure=study && hits.length>=2 && hits[0]<drop && plan.selected?.at(-1)?.converted
  const pair=timing?.phrase.plantBreak?.to
  const bridgeAt=timing?.phrase.plantBreak?.from
  const resting=frame=>bridgeAt!=null && frame>=bridgeAt && frame<pair
  strings(0,study ? stop+10 : drop+55,38,study ? .075 : .106)
  strings(0,drop+32,57,study ? .032 : .043)
  brass(2,26,study ? .23 : .35,Math.min(stop,145))
  if (!study) air(drop-104,104,.85)
  if(study){
    // Keep the upper voice through a drum break. One cue inside a long gap
    // leaves room for the reaction, then the groove returns on the result.
    if (timing.phrase.pickup !== null) {
      const at = timing.phrase.pickup
      drum(at,.44)
      for (let i=0;i<3;i++) note(at+i*beat/2,beat*.32,i%2 ? .3 : -.3,
        (t,u)=>.11*(1-u)**2*sin(tau*hz(69-i*2)*t)/(1+i))
    }
    // A short original motif trades sides across four-beat phrases. Leave
    // space on impact frames instead of triggering one more click per frag.
    const motif = [62,69,72,65, 62,67,70,69, 65,72,74,69, 65,64,60,57]
    function pluck(at,pitch,dur,amp,pan) {
      if (at<0 || resting(at) || hits.some(h=>Math.abs(at-h)<6)) return
      note(at,dur,pan,(t,u)=>{
        const x=tau*hz(pitch)*t
        return amp*Math.min(1,t*130)*Math.exp(-3.4*u)*(1-u)*
          (sin(x+.47*sin(x*2.004)*Math.exp(-24*t))+.44*sin(x*.996)+.13*sin(3*x))
      })
    }
    for(let n=-Math.floor(drop/beat);drop+n*beat<last;n++){
      const at=drop+n*beat
      if(at>=stop && at<drop) continue
      const i=(n%16+16)%16
      const pan=i%4<2 ? -.29 : .29
      const shift=[.5,0,.5,.25][i%4]
      pluck(at+beat*shift,motif[i],beat*1.25,n<0 ? .13 : .19,pan)
      if(i%4===2) pluck(at+beat*.81,motif[i]-7,beat*.66,.085,-pan)
    }
    // On a retake the final frag resolves the phrase. Give the long lead a
    // progressing bass line, leave the paired shots clear and let the
    // last chord breathe during a pullback.
    if (pressure) {
      const entry=hits[0]
      const chords=[38,34,29,36,38,34,31,33]
      const duck=f=>hits.some(h=>Math.abs(h-f)<8)
      const pattern=[0,.75,1.5,2.75,3.5]
      function bass(at,root,duration,amp) {
        note(at,duration,0,(t,u)=>{
          const x=tau*hz(root)*t
          return amp*Math.min(1,70*t)*Math.min(1,6*(1-u))*(1-.25*u)*
            (.68*sin(x)+.32*Math.tanh(1.6*sin(2*x)+.4*sin(3*x)))
        })
      }
      for(let n=-4*Math.floor((drop-entry+beat*2)/(4*beat));n<0;n+=4){
        const at=drop+n*beat
        if(at>=stop) break
        const root=chords[(Math.floor(n/4)%8+8)%8]
        const semi=[38,31,33].includes(root)?3:4
        const drive=at>drop-28*beat
        for(const [step,pitch] of [[0,root],[1.75,root],[3,root+7]]) {
          const t=at+step*beat
          if (!resting(t)) bass(t,pitch,beat*(step===0?1.54:step===3?.94:1.08),duck(t)?.11:drive?.26:.21)
        }
        for(const pitch of [root+12,root+19,root+24+semi])
          strings(at-4,beat*4.6,pitch,drive?.069:.046)
        for (const step of pattern) {
          const t0=at+beat*step
          if(duck(t0)||resting(t0))continue
          const pitch=root+24+(step===3.5?7:step===1.5?semi:0)
          note(t0,beat*.75,step%1===0?-.24:.26,(t,u)=>{
            const x=tau*hz(pitch)*t
            return .098*Math.exp(-5*u)*(sin(x+.55*sin(1.998*x))+.36*sin(x*2.999))
          })
        }
        for(let j=0;j<8;j++){
          const t0=at+j*beat/2
          if(duck(t0)||resting(t0)) continue
          if(j===4) {
            let last=0
            note(t0,beat*.64,0,(t,u)=>{
              const x=noise(),crack=x-last;last=x
              return (.31*crack+.36*sin(tau*189*t))*Math.exp(-5*u)*(1-u)
            })
          } else if (drive && j===3) drum(t0,.33)
          if(drive||j%2) note(t0,3,j%2?.39:-.4,(t,u)=>.12*(1-u)**3*noise())
        }
      }
      if(entry>32) air(entry-30,30,.24)
      if (bridgeAt!=null) {
        air(pair-beat,beat,.38)
        brass(pair,26,.31,beat*5)
        for(let i=0;i<3;i++){
          const t=pair+i*beat
          if(i>0) drum(t,.52)
          bass(t,[26,26,29][i],beat*.87,.36)
        }
      }
      const sustain=Math.min(frames-drop,beat*12)
      for(const pitch of [38,45,53,57,62]) strings(drop,sustain,pitch,.076)
      bass(drop,38,Math.min(sustain,beat*4),.22)
      for(const [i,pitch] of [69,65,64,62,57,53].entries()){
        const f=drop+beat*(1+i*.75)
        if(f<frames-9) pluck(f,pitch,beat*2.1,.19,i%2 ? .35 : -.35)
      }
    }
    air(drop-beat*.7,beat*.7,.23)
    for(let i=2;i<=Math.floor(drop/beat);i++){
      const at=drop-i*beat
      if(at>=stop || resting(at)) continue
      if(i%2===0 && !(pressure && hits.some(h=>Math.abs(h-at)<8))) drum(at,pressure?.52:.29)
      note(at+beat/2,beat*.42,.1,(t,u)=>.22*sin(tau*hz(i%4===0?38:33)*t)*(1-u)**1.7)
      for(const side of [-1,1]) note(at+(side<0 ? .25 : .75)*beat,3,side*.35,(t,u)=> (pressure?.025:.085)*noise()*(1-u)**2)
    }
  }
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
    if(!hits.some(h=>Math.abs(h-at)<8) && (study || n%2===0 || full)) drum(at,study ? .43 : .58)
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
  if (!study) for(const c of plan.clips) if(c.at>0 && !c.replay && c!==flight) air(c.at-19,19,.36)
  if (study && timing.phrase.replayAt != null) {
    // An approved reverse is part of the same musical phrase, not a fifth frag.
    const tail=timing.phrase.replayAt
    strings(tail-18,frames-tail+22,57,.078)
    for(let at=drop+Math.ceil((tail-drop)/beat)*beat;at<frames;at+=beat)
      note(at,beat*.7,.2,(t,u)=>.08*sin(tau*hz(50)*t)*(1-u)**2)
  }
  for(const f of new Set([drop,...hits])){
    if(!study || timing.accents.includes(f) || f===strike) drum(f,study ? .78 : .92)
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
  const accents = study ? [...new Set([...timing.accents, strike].filter(Number.isFinite))] : hits
  return {path,alignment:{method:'original-score',bpm:3600/beat,...(study && {...timing,accents}),
    drop:drop/60,matches:accents.map(frame=>({frame,onset:frame/60,errorMs:0}))}}
}
