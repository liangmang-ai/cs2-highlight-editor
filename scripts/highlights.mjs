import { parseArgs } from 'node:util'
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import parser from '@laihoe/demoparser2'
import { findPlays, assemble } from './plan.mjs'
import { capture, gamePatch } from './record.mjs'
import { utilityEvents } from './utility.mjs'
import { annotate } from './shots.mjs'
import { projectionFields } from './projection.mjs'
import { direct } from './director.mjs'
import { render } from './render.mjs'

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...Object.fromEntries(
      ['mode', 'player', 'patch', 'seconds', 'out', 'cs2', 'hlae', 'bgm', 'drop', 'render', 'edit'].map(
        (k) => [k, { type: 'string' }],
      ),
    ),
    list: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})

args.mode ??= 'auto'
const usage = `node scripts/highlights.mjs <demo.dem> [...] --list
node scripts/highlights.mjs <demo.dem> [...] --player <SteamID64|exact name> [--mode auto|montage|burst|clutch|reverse] [--seconds 45] [--out highlights] [--patch 14201]
  Add --cs2 <cs2.exe> --hlae <HLAE.exe> for Windows offline recording + MP4.
node scripts/highlights.mjs --render <existing output folder> [--bgm music.wav [--drop 12.3]] [--edit edit.json]`

function analyze(file, source, player) {
  const events = parser.parseEvents(
    file,
    [
      'round_start',
      'round_freeze_end',
      'round_end',
      'weapon_zoom',
      'weapon_fire',
      ...(args.mode === 'auto'
        ? [
            'fire_bullets',
            'bullet_impact',
            'player_jump',
            'bomb_abortdefuse',
            'bomb_exploded',
            ...utilityEvents,
          ]
        : []),
      'weapon_reload',
      'bomb_beginplant',
      'bomb_planted',
      'bomb_begindefuse',
      'hegrenade_detonate',
      'player_death',
      'bomb_defused',
    ],
    [
      'team_num',
      'user_id',
      'yaw',
      'X',
      'Y',
      'Z',
      ...(args.mode === 'auto' ? ['health', 'active_weapon_ammo', 'is_airborne'] : []),
    ],
    ['is_warmup_period', 'total_rounds_played'],
  )
  const ticks = [
    ...new Set(
      events
        .filter(
          (e) =>
            e.tick > 0 &&
            ((e.event_name === 'player_death' && e.attacker_steamid === player) ||
              (args.mode === 'auto' && e.event_name === 'bomb_defused' && e.user_steamid === player)),
        )
        .map((e) => e.tick - 1),
    ),
  ]
  if (!ticks.length && args.mode !== 'auto') return []
  const rows = ticks.length ? parser.parseTicks(file, ['team_num', 'is_alive'], ticks) : []
  const plays = findPlays(events, rows, player, args.mode).map((p) => ({ ...p, source }))
  if (args.mode !== 'auto') return plays
  const sampled = [
    ...new Set(
      plays.flatMap((p) =>
        p.hits
          .filter((h) => h.fired)
          .flatMap((h) => [
            ...Array.from({ length: 19 }, (_, i) => h.fire - 18 + i),
            ...Array.from({ length: 18 }, (_, i) => h.tick - 18 + i),
          ]),
      ),
    ),
  ]
    .filter((t) => t > 0)
    .sort((a, b) => a - b)
  // An empty tick filter would request the whole demo.
  let views = []
  if (sampled.length) {
    try {
      views = parser.parseTicks(file, projectionFields, sampled)
    } catch {
      console.warn('Camera properties unavailable. Keeping view angles only.')
      views = parser.parseTicks(file, ['yaw', 'pitch', 'is_alive'], sampled, [player])
    }
  }
  return annotate(
    plays,
    events,
    player,
    views.filter((r) => r.steamid === player),
    views,
  )
}

async function main() {
  if (args.help) return console.log(usage)
  const dir = resolve(args.render ?? args.out ?? 'highlights')
  const drop = args.drop === undefined ? undefined : Number(args.drop)
  if (drop !== undefined && (!Number.isFinite(drop) || drop < 0 || !args.bgm || !args.drop.trim()))
    throw Error('Pass --bgm with a non-negative --drop in seconds.')
  const music = args.bgm && { path: realpathSync(args.bgm), drop }
  if (args.render) {
    const edit = args.edit ? JSON.parse(readFileSync(args.edit, 'utf8')) : undefined
    return render(dir, JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')), music, edit)
  }
  if (args.edit) throw Error('--edit is for --render only.')
  if (!positionals.length) throw Error(usage)
  const seconds = Number(
    args.seconds ?? { auto: 45, burst: 18, clutch: 75, montage: 45, reverse: 12 }[args.mode],
  )
  if (!Number.isFinite(seconds) || seconds <= 0) throw Error('Expected positive --seconds')
  const recording = !!(args.cs2 || args.hlae)
  if (recording && !(args.cs2 && args.hlae)) throw Error('Pass both --cs2 and --hlae')
  const patch = recording ? gamePatch(args.cs2) : args.patch
  const sources = []
  for (const path of new Set(positionals.map((p) => realpathSync(p)))) {
    if (!/\.dem$/i.test(path)) throw Error('Extract the .dem first: ' + path)
    const { patch_version: version, map_name: map } = parser.parseHeader(path)
    if (patch && String(version) !== patch) {
      console.warn('Skipping incompatible patch', version, path)
      continue
    }
    const players = parser.parsePlayerInfo(path).filter((p) => /^[1-9]\d{16}$/.test(p.steamid))
    console.log(path, map, version)
    if (args.list) console.table(players.map(({ name, steamid }) => ({ name, steamid })))
    sources.push({ path, map, version, players })
  }
  if (!sources.length) throw Error('No compatible demos.')
  if (args.list) return
  const common = sources[0].players.filter((p) =>
    sources.every((s) => s.players.some((q) => q.steamid === p.steamid)),
  )
  const pool = args.player
    ? sources
        .flatMap((s) => s.players)
        .filter((p) => p.steamid === args.player || p.name === args.player)
    : common
  const ids = new Set(pool.map((p) => p.steamid))
  if (ids.size !== 1) throw Error('Player missing or ambiguous. Use --list then --player <SteamID64>.')
  const [player] = ids
  const plays = sources.flatMap((s, i) => analyze(s.path, i, player))
  const plan = direct(
    {
      player,
      sources: sources.map(({ path, map, version }) => ({ path, map, version })),
      ...assemble(plays, seconds, args.mode),
    },
    seconds,
  )
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' })
  console.table(
    plan.selected.map((p) => ({
      map: sources[p.source].map,
      round: p.round,
      kills: p.hits.length,
      objective: p.objective?.kind ?? p.support?.kind ?? '',
      HS: p.heads,
      rapid: p.rapid,
      clutch: p.converted ? '1v' + p.clutch : '',
      seconds: (p.frames / 60).toFixed(2),
      score: p.score,
    })),
  )
  if (plan.auto)
    console.table(plan.clips.map(({ id, treatment, reason }) => ({ id, treatment, reason })))
  console.log(join(dir, 'plan.json'), plan.frames / 60, 's before finishing')
  if (!recording && music) console.warn('Planning only. Pass --bgm again with --render to mix.')
  if (recording) {
    await capture(dir, plan, args)
    render(dir, plan, music)
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
