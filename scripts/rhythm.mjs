// Music follows the final edit clock. A grid line, an audible accent and
// a change of view are different events, even when their frame numbers agree.
export const flashProfile = plan => plan.creator?.uid === '3706935534684514'

export function pulseFrames(hits, drop) {
  const cues = [...new Set(hits)].sort((a,b) => a-b)
  // Quarter-frame precision includes a 160 BPM pulse on a 60 fps timeline.
  let best = 24, min = Infinity
  for (let beat = 22; beat <= 26; beat += .25) {
    let loss = .4 * Math.abs(beat-24)
    for (const [i,frame] of cues.entries()) {
      const d = frame-drop
      const distance = Math.abs(d - Math.round(d/beat)*beat)
      // Keep the first and last hits prominent. Allow syncopation inside a run.
      const cost = i === 0 || i === cues.length-1 ? distance :
        Math.min(distance, beat/2-distance+1.5)
      loss += Math.min(6,cost)
    }
    if (loss < min) { min = loss; best = beat }
  }
  return best
}

export function composition(plan) {
  const hits = [...new Set(plan.clips.filter(c => !c.replay).flatMap(c => c.impacts ?? []))].sort((a,b) => a-b)
  const drop = plan.dropFrame
  const beat = pulseFrames(hits, drop)
  const room = drop / beat
  const count = room >= 10 ? 8 : room >= 6 ? 4 : room >= 3 ? 2 : 0
  const breakAt = drop - count * beat
  const pickup = count === 8 ? drop - 4*beat : null
  const grid = hits.map(frame => {
    const delta = frame - drop
    const offsetFrames = delta - Math.round(delta / beat) * beat
    return { frame, offsetFrames, nearestHalfFrames:delta-Math.round(2*delta/beat)*beat/2 }
  })
  const ending = hits.at(-1) ?? drop
  const pressure=hits.length>=2 && hits[0]<drop && plan.selected?.at(-1)?.converted
  const pair=pressure ? hits.find((h,i)=>i>0 && hits[i+1]-h<=90 && h<breakAt-4*beat) : undefined
  const plant=plan.clips.filter(c=>!c.replay).flatMap(c=>(c.marks??[]).filter(m=>m.kind==='bomb_planted')
    .map(m=>m.frame??c.at+Math.round((m.tick-c.start)*60/64))).find(f=>f<pair)
  const plantBreak=plant!=null ? {from:Math.max(plant-beat,pair-8*beat),to:pair} : null
  const accents = [...new Set([...(pressure ? [hits[0]] : []),...(plantBreak ? [pair] : []),drop, ending])].sort((a,b)=>a-b)
  return { pulseFrames:beat, bpm:3600/beat, grid, accents,
    phrase:{ ...(plantBreak && {plantBreak}), breakAt:count ? breakAt : null, pickup, returnAt:drop, lastImpact:ending,
      replayAt:plan.clips.find(c=>c.optionalReverse)?.at ?? null } }
}

export function reactionView(clip) {
  if (!clip.reaction) return
  const from = Math.round((clip.reaction.tick-clip.start)*60/64)-42
  if (from < 20 || from+78 > clip.frames) return
  // Avoid a flash of POV between two consecutive establishing views.
  // Only extend the proposed recording; never stretch already approved footage.
  const tail = clip.frames - from - 78
  const clear = !clip.impacts?.length && !clip.outcome && !clip.handoff && !clip.replay &&
    !(clip.marks ?? []).some(m => (m.tick-clip.start)*60/64 >= from+78)
  return { from, frames:78+(clear && tail<=12 ? tail : 0), factor:1 }
}

function anchors(alignment) {
  if (alignment?.method === 'original-score' && alignment.phrase) {
    const { breakAt, pickup, returnAt } = alignment.phrase
    return [breakAt, pickup, returnAt].filter(Number.isFinite)
  }
  return [...(alignment?.section?.anchors ?? [])]
}

// Only shorten an approved overlay. Never move its source clock, the underlying
// POV, a gunshot or a speed ramp. Entry may move later, exit may move earlier.
export function cameraTrim(c, alignment, external = c.external) {
  if (!external || c.replay || c.line || c.handoff || external.factor !== 1 ||
      c.dissolve || c.segments?.some(s=>s.speed !== 1)) return
  const start = c.at + external.from, end = start + external.frames
  const danger = [...(c.impacts ?? []), ...(c.marks ?? []).map(m =>
    m.frame ?? c.at + (m.tick - c.start) * 60/64)].filter(Number.isFinite)
  if (c.reaction) danger.push(c.at + (c.reaction.tick-c.start)*60/64)
  if (Number.isFinite(c.outcomeFrame)) danger.push(c.outcomeFrame)
  const points = anchors(alignment)
  const beat = alignment?.pulseFrames
  for (const edge of [start,end]) {
    if (!beat || !alignment.phrase) continue
    const { returnAt, breakAt } = alignment.phrase
    const n = Math.round((edge-returnAt)/beat)
    const frame = returnAt + beat*n
    // No imaginary drum in a rest. The intro plays only even kicks.
    if ((n >= 0 && frame <= alignment.phrase.lastImpact) ||
        (n < 0 && n%2 === 0 && frame < (breakAt ?? returnAt))) points.push(frame)
  }
  function trim(edge, sign) {
    if (edge === c.at || edge === c.at+c.frames) return 0
    const unsafe = f => danger.some(t=>Math.abs(t-f)<=18) ||
      c.impacts?.some((t,i,a)=>i>0 && t-a[i-1]<=90 && f>a[i-1] && f<t)
    if (unsafe(edge)) return 0
    const options = points.map(t => (Math.round(t)-edge)*sign)
      .filter(d=>d>=0 && d<=3 && !unsafe(edge+sign*d))
    return options.length ? Math.min(...options) : 0
  }
  const head = trim(start,1), tail = trim(end,-1)
  if (external.frames-head-tail < 24) return
  return { inFrame:start+head, outFrame:end-tail, head, tail }
}

export function cutReport(plan, alignment, preview=false) {
  const edits=[]
  for (const c of plan.clips) {
    if (c.at > 0) edits.push({id:c.id,frame:c.at,kind:c.replay ? 'replay' : c.dissolve ? 'dissolve' : 'source'})
    for (const insert of c.inserts ?? []) {
      edits.push({id:insert.id,frame:c.at+insert.from,kind:'external',role:insert.role})
      edits.push({id:insert.id,frame:c.at+insert.from+insert.frames,kind:'pov',role:insert.role})
    }
    const view = preview ? (reactionView(c) ?? (c.camera && {from:0,frames:c.camera.frames,factor:1})) :
      (c.cameraUsed && (c.line ?? c.external ?? (c.camera && {from:0,frames:c.camera.frames})))
    if (!view) continue
    const trim = preview ? cameraTrim(c,alignment,view) : c.cameraTrim
    const from = trim?.inFrame ?? c.at + view.from
    const to = trim?.outFrame ?? c.at + view.from + view.frames
    if (from > c.at) edits.push({id:c.id,frame:from,kind:'external',trim:trim?.head ?? 0})
    if (to < c.at+c.frames) edits.push({id:c.id,frame:to,kind:'pov',trim:trim?.tail ?? 0})
  }
  return edits.sort((a,b)=>a.frame-b.frame)
}

export function previewRhythm(plan) {
  const music = {method:'original-score', ...composition(plan)}
  const context=plan.clips.filter(c=>!c.replay).flatMap(c=>(c.marks??[]).filter(m=>m.setup)
    .map(m=>({kind:m.kind,tick:m.tick,frame:m.frame??c.at+Math.round((m.tick-c.start)*60/64)})))
  return { status:'provisional', fps:60, ...music, context, cuts:cutReport(plan,music,true) }
}
