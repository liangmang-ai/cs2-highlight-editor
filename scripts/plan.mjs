import { withContext, supportBeat, bonus, motif } from './context.mjs'
import { objectiveBeat } from './objective.mjs'
import { sniper, clean } from './shots.mjs'
// Source intervals are [start, end) in demo ticks. The cut clock is 60 fps.
const rate = 64
const ticks = (seconds) => Math.round(rate * seconds)
const gun = (event) => event.weapon?.replace(/^weapon_/, '')
const validTeam = (team) => team === 2 || team === 3

// demoparser2 emits side labels on some tournament demos, including
// the Singapore Major. Normalize once before evaluating objectives or clutches.
export function winnerTeam(winner) {
  if (winner === 'T' || winner === '2') return 2
  if (winner === 'CT' || winner === '3') return 3
  return validTeam(winner) ? winner : null
}

function facing(e) {
  if (![e.attacker_X, e.attacker_Y, e.user_X, e.user_Y, e.user_yaw].every(Number.isFinite)) return false
  const bearing = (Math.atan2(e.attacker_Y - e.user_Y, e.attacker_X - e.user_X) * 180) / Math.PI
  return Math.abs(((bearing - e.user_yaw + 540) % 360) - 180) <= 60
}

// Keep the start of the actual burst, including a scope or HE setup.
// A previous unrelated shot at another angle shouldn't buy five seconds of dead air.
function engagement(kill, actions, start) {
  const shots = actions.filter(
    (e) =>
      e.tick <= kill.tick &&
      e.tick >= kill.tick - ticks(4) &&
      e.event_name === 'weapon_fire' &&
      gun(e) === gun(kill),
  )
  let fire = shots.at(-1)?.tick ?? kill.tick
  for (const shot of shots.reverse()) {
    if (fire - shot.tick > ticks(0.42)) break
    fire = shot.tick
  }
  const setup = actions.filter(
    (e) =>
      e.tick <= fire &&
      fire - e.tick <= ticks(2.5) &&
      (e.event_name === 'weapon_zoom' || gun(e) === 'hegrenade'),
  )
  return {
    fired: !!shots.length,
    setupTick: setup[0]?.tick ?? fire,
    yaw: kill.attacker_yaw,
    victimSlot: Number.isInteger(kill.user_user_id) ? kill.user_user_id + 1 : null,
    tick: kill.tick,
    weapon: gun(kill),
    headshot: !!kill.headshot,
    front: facing(kill),
    smoke: !!kill.thrusmoke,
    blind: !!kill.attackerblind,
    penetrated: Number(kill.penetrated ?? 0),
    noScope: !!kill.noscope,
    fire,
    start: Math.max(start, Math.min(fire - ticks(1.25), (setup[0]?.tick ?? fire) - ticks(0.45))),
  }
}

function append(spans, start, end, bridge) {
  const tail = spans.at(-1)
  if (tail && start <= tail.end + ticks(bridge)) {
    tail.start = Math.min(tail.start, start)
    tail.end = Math.max(tail.end, end)
  } else spans.push({ start, end })
}

function roundPlay(round, roster, player, mode) {
  const { events, live, result } = round
  const deaths = events.filter((e) => e.event_name === 'player_death')
  const kills = deaths.filter(
    (e) =>
      e.attacker_steamid === player &&
      e.user_steamid !== player &&
      validTeam(e.user_team_num) &&
      validTeam(e.attacker_team_num) &&
      e.user_team_num !== e.attacker_team_num,
  )
  const died = deaths.find((e) => e.user_steamid === player)
  const auto = mode === 'auto'
  const objective = auto ? objectiveBeat(events, player, live, result) : null
  if (objective) {
    const snapshot = roster.get(objective.tick - 1)
    objective.opponentsAlive = snapshot?.some(
      (r) => r.steamid === player && r.team_num === 3 && r.is_alive,
    )
      ? snapshot.filter((r) => r.team_num === 2 && r.is_alive).length
      : null
  }
  if (!kills.length) {
    if (!auto) return
    const support = objective ? null : supportBeat(events, player, live, died)
    const beat = objective ?? support
    if (!beat || !(beat.slot > 0)) return
    const { start, end, slot } = beat
    const pressure =
      objective && (objective.tight || objective.interrupted || objective.opponentsAlive > 0)
    return {
      round: live.total_rounds_played + 1,
      won: result.winner === (support?.team ?? 3),
      slot,
      objective,
      support,
      defused: !!objective,
      clutch: 0,
      converted: false,
      rapid: 0,
      heads: 0,
      score: support ? 14 : pressure ? 25 : 6,
      activity: [],
      hits: [],
      spans: [{ start, end }],
      frames: frame(end - start),
    }
  }
  const team = kills[0].attacker_team_num
  const won = result.winner === team
  // Verify the actual live state immediately before a kill. Five kills ≠ 1v5.
  let clutch = 0
  let clutchTick
  for (const k of kills) {
    const rows = roster.get(k.tick - 1) ?? []
    const alive = rows.filter((r) => r.is_alive && validTeam(r.team_num))
    const allies = alive.filter((r) => r.team_num === team)
    const enemies = alive.length - allies.length
    if (allies.length === 1 && allies[0].steamid === player && enemies > clutch) {
      clutch = enemies
      clutchTick = k.tick
    }
  }
  const converted = clutch >= 2 && won && !died
  // Preserve tactical beats even when they did not earn a utility assist.
  const staging = []
  if (auto) for (const e of events) {
    if (e.user_steamid === player) {
      if (e.event_name==='weapon_fire' && ['hegrenade','flashbang','smokegrenade','incgrenade','molotov'].includes(gun(e)))
        staging.push({kind:'throw-'+gun(e),tick:e.tick})
      if (['bomb_planted','bomb_pickup','hegrenade_detonate','flashbang_detonate','smokegrenade_detonate','inferno_startburn'].includes(e.event_name))
        staging.push({kind:e.event_name,tick:e.tick})
    }
    if (e.event_name==='player_death' && e.attacker_team_num===team && e.attacker_steamid!==player && e.user_team_num!==team)
      staging.push({kind:'ally-kill',tick:e.tick})
  }
  if (converted) {
    const loss=deaths.findLast(e=>e.user_team_num===team && e.tick<clutchTick)
    if (loss) staging.push({kind:'last-teammate',tick:loss.tick})
  }
  const actions = events.filter(
    (e) =>
      e.user_steamid === player &&
      ['weapon_fire', 'weapon_zoom', 'hegrenade_detonate'].includes(e.event_name),
  )
  const narrative = (mode === 'clutch' || mode === 'auto') && converted
  const relevant = narrative ? kills.filter((k) => k.tick >= clutchTick) : kills
  const hits = relevant.map((k) => {
    const hit = engagement(k, actions, live.tick)
    return auto ? withContext(hit, k, events, player, live.tick) : hit
  })
  // A low health value can persist through the round. Establish it once.
  if (auto) {
    let established = false
    for (const h of hits) {
      if (!h.lowHP) continue
      if (established) delete h.lowHP
      established = true
    }
  }
  const spans = []
  let rapid = 0
  for (const [i, h] of hits.entries()) {
    const gap = i ? h.tick - hits[i - 1].tick : Infinity
    if (gap <= ticks(1.5)) rapid++
    if (h.tick === clutchTick && clutch >= 2)
      h.start = Math.max(live.tick, Math.min(h.start, h.fire - ticks(2)))
    append(spans, h.start, h.tick + (h.tail ?? ticks(1)), gap <= ticks(6) ? 6 : 0.6)
  }
  const last = hits.at(-1).tick
  if (narrative) {
    // Keep the change in odds and objective play. Bridge reloads, scope changes,
    // repositioning and short waits, but elide long rotations without events.
    const loss = deaths.filter((d) => d.user_team_num === team && d.tick < clutchTick).at(-1)
    const beats = [...spans]
    if (loss && clutchTick - loss.tick <= ticks(12)) {
      beats.push({ start: Math.max(live.tick, loss.tick - ticks(0.4)), end: loss.tick + ticks(1) })
    }
    for (const e of events) {
      if ((e.user_steamid !== player && e.event_name !== 'bomb_planted') || e.tick < hits[0].start)
        continue
      if (
        [
          'bomb_beginplant',
          'bomb_planted',
          'bomb_begindefuse',
          'bomb_defused',
          'weapon_reload',
          'weapon_zoom',
        ].includes(e.event_name)
      ) {
        beats.push({
          start: Math.max(live.tick, e.tick - ticks(0.5)),
          end: Math.min(e.tick + ticks(1), result.tick + ticks(1)),
        })
      }
    }
    spans.length = 0
    for (const b of beats.sort((a, b) => a.start - b.start)) append(spans, b.start, b.end, 10)
  }
  const defuse = events.find((e) => e.event_name === 'bomb_defused' && e.user_steamid === player)
  if (won && !died && (converted || defuse || result.tick - last <= ticks(2))) {
    // A separated result beat shows the actual defuse/win instead of a long rotation.
    append(
      spans,
      Math.max(last, result.tick - ticks(defuse ? 1.8 : 1)),
      result.tick + ticks(narrative ? 1.8 : 1.15),
      narrative ? 10 : 1,
    )
  }
  if (objective) {
    // Re-merge in source order. A late trade or a grenade may need a
    // pre-roll that starts before the preceding span.
    spans.push({ start: objective.start, end: objective.end })
  }
  if (auto) {
    const intervals = spans.splice(0).sort((a, b) => a.start - b.start)
    for (const span of intervals) append(spans, span.start, span.end, 0.6)
  }
  if (died) {
    if (died.tick <= last) return // posthumous utility needs a different camera
    spans.at(-1).end = Math.min(spans.at(-1).end, died.tick)
  }
  const count = hits.length
  const heads = hits.filter((h) => h.headshot).length
  const score =
    (auto ? bonus(hits) : 0) +
    (objective?.interrupted || objective?.tight || objective?.opponentsAlive > 0 ? 8 : 0) +
    count * 10 +
    rapid * 5 +
    heads * 2 +
    (converted ? clutch * 7 : 0) +
    (won ? 3 : 0) +
    (defuse ? 4 : 0) +
    hits.filter((h) => h.front && !h.smoke).length * 2 +
    hits.filter((h) => h.noScope).length * 3 -
    (spans.length - 1) * 2
  return {
    round: live.total_rounds_played + 1,
    won,
    ...(staging.length ? {staging} : {}),
    clutch,
    converted,
    rapid,
    heads,
    score,
    defused: !!defuse,
    ...(objective && { objective }),
    // Do not accelerate utility, reloads or interactions just because there are no kills.
    activity: events
      .filter(
        (e) =>
          (e.user_steamid === player &&
            ['weapon_fire', 'weapon_reload', 'weapon_zoom', 'hegrenade_detonate'].includes(
              e.event_name,
            )) ||
          e.event_name.startsWith('bomb_'),
      )
      .map((e) => e.tick),

    slot: Number.isInteger(relevant[0].attacker_user_id) ? relevant[0].attacker_user_id + 1 : null,
    hits,
    spans,
    frames: spans.reduce((sum, s) => sum + frame(s.end - s.start), 0),
  }
}

const frame = (delta) => Math.round((delta * 60) / rate)

export function findPlays(events, snapshots, player, mode = 'montage') {
  const roster = new Map()
  for (const row of snapshots) {
    if (!roster.has(row.tick)) roster.set(row.tick, [])
    roster.get(row.tick).push(row)
  }
  const plays = []
  let round
  // On some Valve demos round_start is flagged warmup even in the first real round.
  // Process same-tick kills before round_end, regardless of parser event order.
  const order = (e) => ({ round_start: -2, round_freeze_end: -1, round_end: 1 })[e.event_name] ?? 0
  for (const e of [...events].sort((a, b) => a.tick - b.tick || order(a) - order(b))) {
    if (e.event_name === 'round_start') round = null
    if (e.is_warmup_period) continue
    if (e.event_name === 'round_freeze_end') round = { live: e, events: [] }
    if (!round) continue
    if (e.event_name === 'round_end') {
      const play = roundPlay({ ...round, result: { ...e, winner:winnerTeam(e.winner) } }, roster, player, mode)
      if (play) plays.push(play)
      round = null
    } else round.events.push(e)
  }
  return plays
}

// Only claim the kills visible in a single continuous burst.
function bursts(play) {
  return play.spans.flatMap((span) => {
    const hits = play.hits.filter((h) => h.tick >= span.start && h.tick < span.end)
    if (hits.length < 2) return []
    const rapid = hits.filter((h, i) => i && h.tick - hits[i - 1].tick <= ticks(1.5)).length
    const heads = hits.filter((h) => h.headshot).length
    return [
      {
        source: play.source,
        round: play.round,
        slot: play.slot,
        won: play.won,
        hits,
        rapid,
        heads,
        spans: [span],
        frames: frame(span.end - span.start),
        score: hits.length * 10 + rapid * 6 + heads * 2 + (hits[0].front && !hits[0].smoke ? 4 : 0),
      },
    ]
  })
}

function opener(p) {
  const first = p.hits[0]
  if (!first) return -12
  return (
    (p.objective ? -9 : 0) +
    (first.smoke || first.blind || first.penetrated ? -10 : 0) +
    (first.front ? 3 : 0) +
    p.rapid * 2 -
    (first.tick - first.start) / rate
  )
}

// Paired views use separate capture sessions, but the same source tick.
// Only use a fresh duel. A mid-spray reversal would hide the preceding transfer.
function reversals(play) {
  const first = play.hits[0]
  if (
    !first.front ||
    first.smoke ||
    first.blind ||
    first.penetrated > 0 ||
    !(play.slot > 0) ||
    !(first.victimSlot > 0) ||
    first.victimSlot === play.slot ||
    ['hegrenade', 'inferno', 'world'].includes(first.weapon)
  )
    return []
  const end = Math.min(play.spans[0].end, first.tick + ticks(0.75))
  if (play.hits[1]?.tick < end || end - first.tick < ticks(0.3)) return []
  const spans = [
    { start: first.start, end },
    { start: first.start, end: first.tick + ticks(0.3), replay: true, slot: first.victimSlot },
  ]
  return [
    {
      source: play.source,
      round: play.round,
      slot: play.slot,
      won: play.won,
      hits: [first],
      heads: Number(first.headshot),
      rapid: 0,
      spans,
      frames: spans.reduce((n, s) => n + frame(s.end - s.start), 0),
      score: 10 + Number(first.headshot) * 5 + Number(first.noScope) * 3 + Number(play.won),
    },
  ]
}

// A fast turn gets the victim's view only after the shooter finishes the
// exchange. Never interrupt a transfer, or replay unrelated frags in the span.
function adapt(p, budget) {
  if (p.converted || p.defused || p.clutch >= 2 || !(p.slot > 0)) return p
  const options = []
  for (const [i, span] of p.spans.entries()) {
    const hits = p.hits.filter((h) => h.tick >= span.start && h.tick < span.end)
    if (hits.length !== 1) continue
    const [h] = hits
    if (
      (motif(h) && motif(h) !== 'trade') ||
      !h.aim?.fast ||
      h.tick - h.fire > ticks(0.25) ||
      span.end - h.tick < ticks(0.3)
    )
      continue
    const [pair] = reversals({ ...p, hits, spans: [span] })
    if (!pair) continue
    const replay = pair.spans[1]
    if (h.tradeTick) replay.start = Math.max(replay.start, h.fire - 80, h.tradeTick + 1)
    if (replay.start > h.fire - 32) continue
    const frames = p.frames + frame(replay.end - replay.start)
    if (frames <= budget) options.push({ i, replay, frames, aim: h.aim })
  }
  if (!options.length) return p
  const { i, replay, frames } = options.sort(
    (a, b) => b.aim.degreesPerSecond - a.aim.degreesPerSecond,
  )[0]
  const spans = p.spans.slice()
  spans[i] = { ...spans[i], pairedPOV: true }
  spans.splice(i + 1, 0, replay)
  return { ...p, spans, frames, paired: true, score: p.score + 5 }
}

// A single clean AWP/Scout shot can contribute a distinct beat even when
// faster multi-kills outrank it. Never pad the reel with repeated singles.
function isolatedSniper(p) {
  return p.hits.some(
    (h) =>
      sniper(h) &&
      clean(h) &&
      !h.noScope &&
      !h.aim?.fast &&
      p.spans.some(
        (s) =>
          !s.replay &&
          h.tick >= s.start &&
          h.tick < s.end &&
          s.end - h.tick >= 26 &&
          p.hits.filter((k) => k.tick >= s.start && k.tick < s.end).length === 1,
      ),
  )
}

export function assemble(plays, seconds, mode = 'montage') {
  let pool
  if (mode === 'auto') pool = plays.map((p) => adapt(p, Math.floor(seconds * 60)))
  else if (mode === 'reverse') pool = plays.flatMap(reversals)
  else if (mode === 'burst') pool = plays.flatMap(bursts)
  else if (mode === 'clutch') pool = plays.filter((p) => p.converted)
  else if (mode === 'montage') pool = plays
  else throw Error('Expected --mode auto, burst, clutch, reverse or montage')
  const ranked = [...pool].sort((a, b) => b.score - a.score || a.frames - b.frames)
  const selected = []
  let remaining = Math.floor(seconds * 60)
  for (let play of ranked) {
    if (play.paired && (play.frames > remaining || selected.some((p) => p.paired))) {
      play = plays.find((p) => p.source === play.source && p.round === play.round)
    }
    if (play.frames > remaining) continue
    if (!play.hits.length && selected.length) {
      if (play.objective && play.score < 10) continue
      if (selected.some((s) => (s.objective && play.objective) || (s.support && play.support))) continue
    }
    if (
      play.hits.length === 1 &&
      selected.some((p) => p.hits.length) &&
      !play.converted &&
      !play.paired
    ) {
      const addsSniper = mode === 'auto' && isolatedSniper(play) && !selected.some(isolatedSniper)
      const type = mode === 'auto' && (play.objective ? 'defuse' : motif(play.hits[0]))
      const addsStory =
        type &&
        !selected.some((s) => (type === 'defuse' ? s.objective : s.hits.some((h) => motif(h) === type)))
      if (!addsSniper && !addsStory) continue
    }
    selected.push(play)
    remaining -= play.frames
    if (!['auto', 'montage'].includes(mode)) break
  }
  if (!selected.length)
    throw Error('No complete ' + mode + ' candidate fits. Check player, round data and --seconds.')
  // Reserve the payoff. Lead with a readable burst. Alternate weapons where possible.
  // A support cue can open a short reel without displacing its only
  // first-person finish. A pressured defuse may still be the main payoff.
  const finish = selected[0].support ? selected.findIndex((p) => p.hits.length) : 0
  const [closer] = selected.splice(Math.max(0, finish), 1)
  selected.sort((a, b) => opener(b) - opener(a))
  for (let i = 1; i < selected.length; i++) {
    const prev = selected[i - 1].hits.at(-1)?.weapon
    const j = selected.findIndex((p, index) => index >= i && p.hits[0]?.weapon !== prev)
    if (j > i) selected.splice(i, 0, ...selected.splice(j, 1))
  }
  selected.push(closer)
  let frames = 0
  const clips = selected.flatMap((play, i) =>
    play.spans.map((span, j) => {
      const hits = play.hits.filter((h) => h.tick >= span.start && h.tick < span.end)
      const outcome = play.objective ?? play.support
      const clip = {
        id: 'p' + (i + 1) + '_' + (j + 1),
        source: play.source,
        round: play.round,
        slot: play.slot,
        ...span,
        at: frames,
        frames: frame(span.end - span.start),
        impacts: hits.map((h) => frames + frame(h.tick - span.start)),
        ...(outcome &&
          !span.replay &&
          outcome.tick >= span.start &&
          outcome.tick < span.end && {
            outcome: outcome.kind,
            outcomeFrame: frames + frame(outcome.tick - span.start),
          }),
      }
      frames += clip.frames
      return clip
    }),
  )
  const impacts = clips.filter((c) => !c.replay).flatMap((c) => c.impacts)
  const closerOutcome = clips.at(-1).outcomeFrame
  const firstEvent = clips.find((c) => !c.replay && (c.impacts.length || c.outcomeFrame != null))
  const keepLastFrag =
    closer.converted &&
    !closer.objective?.tight &&
    !closer.objective?.interrupted &&
    !(closer.objective?.opponentsAlive > 0)
  const dropFrame =
    mode === 'auto' && closerOutcome != null && !keepLastFrag
      ? closerOutcome
      : mode === 'clutch' || (mode === 'auto' && closer.converted)
        ? impacts.at(-1)
        : (firstEvent.impacts[0] ?? firstEvent.outcomeFrame)
  return { mode, fps: 60, tickRate: rate, frames, dropFrame, clips, selected, ranked }
}
