// One clock for all POVs. A cut switches cameras and never adds or removes time.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import parser from '@laihoe/demoparser2'

const frame = ticks => Math.round(ticks * 60 / 64)
const clean = name => String(name ?? '').trim()
const team = n => n === 'CT' ? 3 : n === 'T' ? 2 : Number(n)
const steam = id => typeof id === 'string' && /^[1-9]\d{16}$/.test(id)

// Identify a single unambiguous burst containing the selected player.
// Repeated kills by one person alone do not make a team highlight.
export function teamRelay(events, { player, round, gap = 128, start, end, lead, latency = 0 }) {
  if (!clean(player) || !Number.isSafeInteger(round) || round < 1 ||
      !Number.isSafeInteger(gap) || gap < 1 || !Number.isSafeInteger(latency) || Math.abs(latency) > 15)
    throw Error('Check player, round, gap and capture latency.')
  const deaths = events.filter(e => e.event_name === 'player_death' && !e.is_warmup_period &&
    e.total_rounds_played === round - 1 && Number.isSafeInteger(e.tick) &&
    steam(e.attacker_steamid) && e.attacker_steamid !== e.user_steamid &&
    [2,3].includes(team(e.attacker_team_num)) && team(e.user_team_num) === 5 - team(e.attacker_team_num))
    .sort((a,b) => a.tick-b.tick)
  const attackers = deaths.filter(e => e.attacker_steamid === clean(player) || clean(e.attacker_name) === clean(player))
  const ids = new Set(attackers.map(e => e.attacker_steamid))
  if (ids.size !== 1) throw Error('Expected one matching attacker in this round. Try SteamID64.')
  const anchor = attackers[0].attacker_steamid
  const side = team(attackers[0].attacker_team_num)
  const runs = []
  for (const e of deaths.filter(e => team(e.attacker_team_num) === side)) {
    if (!runs.length || e.tick - runs.at(-1).at(-1).tick > gap) runs.push([])
    runs.at(-1).push(e)
  }
  const choices = runs.filter(run => run.some(e => e.attacker_steamid === anchor) &&
    new Set(run.map(e => e.attacker_steamid)).size > 1)
  if (choices.length !== 1) throw Error('No unique team sequence. Refine the round or maximum gap in ticks.')
  const run = choices[0], first = run[0].tick, last = run.at(-1).tick
  start ??= Math.max(1, first - 192)
  end ??= last + 160
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || start > first || end <= last)
    throw Error('Every team kill must be inside the common take.')
  lead ??= frame(first-start)+latency
  const at = lead - frame(first-start) - latency
  if (!Number.isSafeInteger(lead) || lead < 0) throw Error('First impact needs a valid frame.')
  const views = []
  const kills = run.map(e => {
    let owner = views.findIndex(v => v.player === e.attacker_steamid)
    if (owner < 0) {
      owner = views.length
      const slot = e.attacker_user_id
      views.push({ id:'pov'+(owner+1), name:clean(e.attacker_name), player:e.attacker_steamid,
        slot:Number.isInteger(slot) && slot >= 0 ? slot+1 : null })
    }
    const sourceFrame = frame(e.tick-start)+latency
    if (sourceFrame < 0 || sourceFrame >= frame(end-start)) throw Error('Latency outside capture.')
    return { tick:e.tick, owner, frame:at+sourceFrame, sourceFrame,
      weapon:e.weapon, headshot:Boolean(e.headshot), victim:clean(e.user_name) }
  })
  const cuts = [{ owner:kills[0].owner, from:Math.max(0,at) }]
  for (let i=1;i<kills.length;i++) {
    const h=kills[i], prev=kills[i-1], current=cuts.at(-1)
    if (current.owner === h.owner) continue
    // Never force a single frame POV flash for simultaneous impacts.
    // Preserve the event and mark it for a wide angle or a labeled replay.
    if (h.frame - prev.frame < 16) { h.needsCoverage=true; continue }
    const from = Math.floor((prev.frame+h.frame)/2)
    current.to=from
    cuts.push({owner:h.owner,from})
  }
  cuts.at(-1).to=at+frame(end-start)
  for (const c of cuts) c.sourceFrame=c.from-at
  return { fps:60,tickRate:64,round,side,anchor,start,end,latency,at,views,kills,cuts,
    elapsedSeconds:(last-first)/64,headshots:kills.filter(k=>k.headshot).length }
}

export function teamPlan(file, opts) {
  const path=resolve(file)
  const header=parser.parseHeader(path)
  const events=parser.parseEvent(path,'player_death',['team_num','user_id'],['total_rounds_played','is_warmup_period'])
  return { map:header.map_name,version:String(header.patch_version), ...teamRelay(events,opts) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const {values,positionals} = parseArgs({allowPositionals:true,options:
    Object.fromEntries(['player','round','gap','start','end','lead','latency','out'].map(k=>[k,{type:'string'}]))})
  if (positionals.length !== 1 || !values.out) throw Error('team.mjs <file.dem> --player <name|id> --round N --out team.json')
  const {player,out,...args}=values
  const opts=Object.fromEntries(Object.entries(args).map(([k,v])=>[k,Number(v)]))
  const plan=teamPlan(positionals[0],{player,...opts})
  writeFileSync(out,JSON.stringify(plan,null,2)+'\n',{flag:'wx'})
  console.table(plan.kills.map(k => ({tick:k.tick,frame:k.frame,player:plan.views[k.owner].name,
    headshot:k.headshot,coverage:k.needsCoverage?'review':'POV'})))
}
