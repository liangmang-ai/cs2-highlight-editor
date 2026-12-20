import { cameraCue } from './angles.mjs'
// Resolve a requested round before ranking, opening a game or creating any files.
export function focusRound(plays, sources, args) {
  if (args.round === undefined && args.expect === undefined) return plays
  if (!/^[1-9]\d*$/.test(args.round) || sources.length !== 1)
    throw Error('Use one demo and a positive --round with --expect.')
  const round = Number(args.round)
  const choices = plays.filter(p => p.round === round)
  if (choices.length !== 1) throw Error('No unique highlight for the requested round. Check the demo and player.')
  if (args.expect !== undefined) {
    const [map, weapon, kills, hs, roster, ...extra] = args.expect.split(':')
    const { hits } = choices[0]
    const clean = w => w?.toLowerCase().replace(/^weapon_/, '').replace(/^usp[-_]?s$/, 'usp_silencer')
    if (!map || !weapon || !/^\d+$/.test(kills) || !/^\d+$/.test(hs) || roster === '' || extra.length)
      throw Error('Expected --expect map:weapon:kills:headshots[:rosterName]')
    const actual = [sources[0].map, [...new Set(hits.map(h => h.weapon))].join('+'),
      hits.length, hits.filter(h => h.headshot).length]
    if (map !== actual[0] || !hits.every(h => clean(h.weapon) === clean(weapon)) ||
      Number(kills) !== actual[2] || Number(hs) !== actual[3] ||
      (roster && !sources[0].players.some(p => p.name.trim().toLowerCase() === roster.toLowerCase())))
      throw Error('Round mismatch. Actual ' + actual.join(':') + '. Check roster and source. No substitution.')
  }
  return choices
}

export function creatorCues(name, selected) {
  if (!['战斗的闪光', '3706935534684514'].includes(name)) throw Error('Unknown creator profile.')
  return {
    uid: '3706935534684514', profile: 'references/creators/3706935534684514/profile.md',
    status: 'planned',
    rounds: selected.map(({ source, round, hits }) => {
      const groups = []
      for (const h of hits) {
        const last = groups.at(-1)
        const item = { tick: h.tick, weapon: h.weapon, hs: h.headshot }
        if (last && (h.tick - last.at(-1).tick <= 96 || h.fire <= last.at(-1).tick)) last.push(item)
        else groups.push([item])
      }
      return { source, round, groups, cues: hits.length ? [
        { shot: '入口与守位同框，等人入画。没有合格机位就保留主角原声预瞄', beforeTick: hits[0].fire },
        ...groups.map(g => ({ shot: '同组连杀实速，保留准星移动与枪声', fromImpact: g[0].tick, throughImpact: g.at(-1).tick })),
        { shot: '反打只解释这次命中，回放单独标记。看不清就用现场余波', replayCandidate: hits.at(-1).tick },
      ] : [{ shot: '无主角击杀。保留拆包或助攻证据，不做枪线回放' }] }
    }),
  }
}

// A named single round may contain its own setup well before the first frag.
// Read real events, never infer utility or incoming players from a title.
export function withLead(play, events, player, budget) {
  const hit = play.hits[0]
  if (!hit || play.hits.length < 2 || play.paired || play.converted || play.defused || play.support ||
    play.objective || !play.spans.length) return play
  const live = events.find(e => e.event_name === 'round_freeze_end' && !e.is_warmup_period &&
    e.total_rounds_played + 1 === play.round && e.tick < hit.tick)
  if (!live) return play
  const span = play.spans[0]
  const cues = events.filter(e => e.tick >= Math.max(live.tick, hit.tick - 64 * 11) && e.tick < hit.fire &&
    (e.event_name === 'bomb_planted' || (e.user_steamid === player && e.event_name === 'weapon_fire' &&
      /^(weapon_)?(hegrenade|molotov|flashbang|smokegrenade|incgrenade)$/.test(e.weapon))))
    .sort((a,b) => a.tick - b.tick)
  const lead = cues.find(e => /hegrenade$/.test(e.weapon)) ??
    cues.find(e => e.event_name === 'bomb_planted') ?? cues.at(-1)
  if (!lead) return play
  const start = Math.max(live.tick, lead.tick - 96)
  if (start >= span.start) return play
  const spans = [{ ...span, start }, ...play.spans.slice(1)]
  let reaction
  // For a multi-player HE, cut from the throw to someone who actually took damage.
  // Only drop a dead interval if both passes still have room for preparation.
  if (/hegrenade$/.test(lead.weapon)) {
    const hurt = events.filter(e => e.event_name === 'player_hurt' && e.attacker_steamid === player &&
      e.tick > lead.tick && e.tick < Math.min(hit.fire, lead.tick + 160) && e.weapon === 'hegrenade' &&
      e.user_team_num !== e.attacker_team_num && e.user_health > 0 && e.dmg_health > 0 &&
      /^[1-9]\d{16}$/.test(e.user_steamid) && Number.isInteger(e.user_user_id) && e.user_user_id >= 0)
      .sort((a,b) => b.dmg_health - a.dmg_health)
    const victim = hurt[0]
    if (victim && new Set(hurt.filter(h => h.tick === victim.tick).map(h => h.user_steamid)).size >= 2) {
      const end = victim.tick + 48
      const next = Math.min(span.start,(cues.find(e => e.tick > end)?.tick ?? hit.fire) - 96)
      const busy = events.some(e => e.tick >= end && e.tick < next &&
        (e.event_name === 'player_death' || e.event_name.startsWith('bomb_') ||
        (e.user_steamid === player && ['weapon_fire','weapon_zoom','weapon_reload'].includes(e.event_name))))
      if (next >= end + 64 && !busy) {
        reaction = { tick:victim.tick, target:victim.user_steamid, slot:victim.user_user_id+1 }
        spans.splice(0,1, {start,end}, {...span,start:next})
      }
    }
  }
  const frames = spans.reduce((n, s) => n + Math.round((s.end - s.start) * 60 / 64), 0)
  if (frames > budget) return play
  return { ...play, spans, frames, lead: { tick: lead.tick, kind: lead.weapon || lead.event_name, reaction } }
}

export function shapeCreator(plan, name) {
  plan.creator = creatorCues(name, plan.selected)
  for (const c of plan.clips) {
    if (c.replay) continue
    const index=Number(c.id.split('_')[0].slice(1))-1
    const cues=plan.selected[index]?.staging ?? []
    c.marks ??= []
    for (const m of cues) if (m.tick>=c.start && m.tick<c.end && !c.marks.some(a=>a.tick===m.tick && a.kind===m.kind))
      c.marks.push({...m,setup:true})
    c.marks.sort((a,b)=>a.tick-b.tick)
  }
  // A POV chain must survive intact even if the ordinary director sees a quiet gap.
  for (const c of plan.clips) {
    if (c.replay || c.impacts.length < 2) continue
    delete plan.auto.clips[c.id]
    c.reason = '实速保留准星移动、枪声与每次命中。' +
      (plan.selected[Number(c.id.split('_')[0].slice(1))-1].lead ? '从本回合道具或下包铺垫开始。' : '')
    if (!plan.clips.some(s => s.camera) && (c.treatment === 'pistol' || c.treatment === 'burst')) {
      const camera = cameraCue(plan, { ...c, treatment: 'burst' })
      if (camera) c.camera = camera
    }
    if (c.camera) c.camera.reason = '从侧后交代掩体和人物位置，首个动作前切回本人。'
  }
  const p = plan.selected[0], c = plan.clips.at(-1)
  if (p?.lead?.reaction && plan.clips[0].impacts.length === 0) {
    plan.clips[0].reaction = p.lead.reaction
    plan.clips[0].reason = '看清高爆手雷出手，再从实际受伤者一侧交代落点。保留投掷者原声。'
  }
  if (plan.selected.length !== 1 || !p || !c || p.converted || p.defused || p.support || p.objective ||
      p.hits.length < 2 || plan.clips.some(s => s.replay || s.handoff) || !(p.slot > 0)) return plan
  const last = p.hits.at(-1)
  if (!last.front || last.blind || last.smoke || last.penetrated || !last.fired || !Number.isInteger(last.victimSlot) ||
      last.victimSlot < 1 || last.victimSlot === p.slot || last.tick < c.start || last.tick >= c.end) return plan
  // The final victim's recording is a separate pass. Keep the source interval inside the POV clip.
  const start = Math.max(c.start, last.tick - 112), end = Math.min(c.end, last.tick + 19)
  const frames = Math.round((end-start)*60/64)
  if (last.tick - start < 48 || end - last.tick < 12 || plan.frames + frames > plan.limitFrames) return plan
  const replay = { id: 'p1_' + (plan.clips.length + 1), source: p.source, round:p.round,
    at: plan.frames, slot:last.victimSlot, start, end, frames, replay:true, optionalReverse:true,
    impacts:[plan.frames + Math.round((last.tick-start)*60/64)], treatment:'reverse',
    reason:'末位对手视角。确认看得见主角和命中后才保留，不能重复计数。',
    marks:[{ kind:'replay', tick:last.tick }] }
  plan.creator.reverse = { id:replay.id, tick:last.tick, requiresApproval:true }
  plan.clips.push(replay)
  plan.frames += frames
  return plan
}

export function approveReverse(source, approved) {
  const last = source.clips.at(-1)
  if (!last?.optionalReverse || approved === last.id) return source
  return { ...source, frames:last.at, clips:source.clips.slice(0,-1) }
}

export { pulseFrames } from './rhythm.mjs'
