// Additional to weapon_fire, hegrenade_detonate and player_death.
export const utilityEvents = [
  'player_hurt',
  'player_blind',
  'flashbang_detonate',
  'inferno_startburn',
  'inferno_expire',
  'smokegrenade_detonate',
  'smokegrenade_expired',
]

const rate = 64
const weapons = new Map([
  ['hegrenade', 'he'],
  ['incgrenade', 'fire'],
  ['molotov', 'fire'],
  ['inferno', 'fire'],
  ['smokegrenade', 'smoke'],
  ['flashbang', 'flash'],
])
const type = (e) => weapons.get(e.weapon?.replace(/^weapon_/, ''))
const sameEntity = (a, b) => a.entityid != null && a.entityid === b.entityid

// Position is only a proximity filter for a kill already flagged thrusmoke.
// Neither the exact plume volume nor what anyone saw can be derived here.
function nearShot(smoke, kill) {
  const axes = ['X', 'Y', 'Z']
  const delta = axes.map((a) => kill['user_' + a] - kill['attacker_' + a])
  const offset = axes.map((a) => smoke[a.toLowerCase()] - kill['attacker_' + a])
  if (
    !axes.every((a) =>
      [kill['user_' + a], kill['attacker_' + a], smoke[a.toLowerCase()]].every(Number.isFinite),
    )
  )
    return false
  const t = offset.reduce((sum, x, i) => sum + x * delta[i], 0) / Math.hypot(...delta) ** 2
  return t >= 0 && t <= 1 && Math.hypot(...offset.map((x, i) => x - t * delta[i])) < 120
}

export function utilityContext(events, player, kill) {
  if (!kill || (kill.event_name && kill.event_name !== 'player_death')) return null
  const attacker = kill.attacker_steamid
  const victim = kill.user_steamid
  const assister = kill.assister_steamid
  const own = player === attacker
  const credited =
    kill.assistedflash === true &&
    assister &&
    assister !== attacker &&
    assister !== victim &&
    kill.assister_team_num === kill.attacker_team_num &&
    [2, 3].includes(kill.attacker_team_num)
  if (
    !player ||
    !attacker ||
    !victim ||
    attacker === victim ||
    player === victim ||
    kill.is_warmup_period ||
    !Number.isSafeInteger(kill.tick) ||
    (kill.user_team_num != null && kill.user_team_num === kill.attacker_team_num) ||
    (!own && !(credited && assister === player))
  )
    return null

  const recent = events
    .filter(
      (e) =>
        !e.is_warmup_period &&
        Number.isSafeInteger(e.tick) &&
        e.tick >= 0 &&
        e.tick <= kill.tick &&
        // Include older smoke blooms as possible competing explanations.
        kill.tick - e.tick <= 24 * rate &&
        (kill.total_rounds_played == null ||
          e.total_rounds_played == null ||
          kill.total_rounds_played === e.total_rounds_played),
    )
    .sort((a, b) => a.tick - b.tick)
  const round = recent.slice(
    recent.findLastIndex((e) => ['round_start', 'round_freeze_end'].includes(e.event_name)) + 1,
  )
  const named = (name) => round.filter((e) => e.event_name === name)
  const expired = (e, name, tick) =>
    named(name).some((end) => sameEntity(e, end) && end.tick >= e.tick && end.tick <= tick)
  const throws = named('weapon_fire').filter(type)
  const candidates = []
  function add(kind, owner, effect, evidence, priority, limit) {
    const grenade = kind.includes('flash') ? 'flash' : kind
    const launch = throws.filter(
      (e) =>
        e.user_steamid === owner &&
        type(e) === grenade &&
        e.tick < effect.tick &&
        effect.tick - e.tick <= limit * rate,
    )
    // A weapon_fire has no projectile ID. Skip ambiguous overlapping throws.
    if (launch.length !== 1) return
    candidates.push({ kind, setupTick: launch[0].tick, effectTick: effect.tick, evidence, priority })
  }

  const flashes = named('flashbang_detonate')
  if (own) {
    for (const blind of named('player_blind')) {
      if (
        blind.attacker_steamid !== player ||
        blind.user_steamid !== victim ||
        !Number.isFinite(blind.blind_duration) ||
        blind.blind_duration <= 0 ||
        kill.tick - blind.tick > rate * Math.min(5, blind.blind_duration)
      )
        continue
      const det = flashes.filter((e) => sameEntity(e, blind) || e.user_steamid === player)
      if (
        det.length &&
        !det.some(
          (e) =>
            e.user_steamid === player &&
            Math.abs(e.tick - blind.tick) <= 1 &&
            (blind.entityid == null || e.entityid == null || sameEntity(e, blind)),
        )
      )
        continue
      add('flash', player, blind, 'player_blind', 4, 3)
    }
  }
  if (credited) {
    const det = flashes.filter((e) => e.user_steamid === assister && kill.tick - e.tick <= rate * 5)
    if (det.length === 1)
      add(own ? 'teammate-flash' : 'flash-assist', assister, det[0], 'assistedflash', 3, 3)
  }

  if (own) {
    const hurts = named('player_hurt').filter(
      (e) =>
        e.attacker_steamid === player &&
        e.user_steamid === victim &&
        e.dmg_health > 0 &&
        kill.tick - e.tick <= 2.5 * rate,
    )
    for (const e of [kill, ...hurts]) {
      const kind = type(e)
      if (kind !== 'fire' && kind !== 'he') continue
      const evidence = e === kill ? 'player_death' : 'player_hurt'
      const priority = e === kill ? 5 : 2
      if (kind === 'he') {
        const det = named('hegrenade_detonate').filter((d) => d.user_steamid === player)
        if (!det.length || det.some((d) => Math.abs(d.tick - e.tick) <= 1))
          add(kind, player, e, evidence, priority, 3)
      } else {
        const burns = named('inferno_startburn').filter(
          (d) => d.user_steamid === player && d.tick <= e.tick,
        )
        const active = burns.filter(
          (d) => e.tick - d.tick <= rate * 8 && !expired(d, 'inferno_expire', e.tick),
        )
        if (active.length === 1) add(kind, player, active[0], evidence, priority, 4)
        else if (!burns.length && e === kill) add(kind, player, e, evidence, priority, 8)
      }
    }
    if (kill.thrusmoke === true) {
      const clouds = named('smokegrenade_detonate').filter(
        (d) => !expired(d, 'smokegrenade_expired', kill.tick) && nearShot(d, kill),
      )
      const [cloud] = clouds
      if (clouds.length === 1 && cloud.user_steamid === player && kill.tick - cloud.tick <= 4 * rate)
        add('smoke', player, cloud, 'smokegrenade_detonate+thrusmoke', 1, 6)
    }
  }

  if (!candidates.length) return null
  candidates.sort((a, b) => a.setupTick - b.setupTick)
  const best = candidates.reduce((a, b) => (b.priority >= a.priority ? b : a))
  return {
    kind: best.kind,
    setupTick: candidates[0].setupTick,
    effectTick: best.effectTick,
    evidence: best.evidence,
    chain: [...new Set(candidates.map((e) => e.kind))],
  }
}
