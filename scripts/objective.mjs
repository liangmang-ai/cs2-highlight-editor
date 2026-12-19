const rate = 64

// An abort followed by a new attempt is observable. Whether the player was
// baiting an opponent cannot be inferred from the event sequence.
function attempts(events) {
  let active, aborted
  const interruptions = []
  for (const e of events) {
    if (e.event_name === 'bomb_begindefuse') {
      if (aborted && e.tick > aborted.abortTick) interruptions.push({ ...aborted, resumeTick: e.tick })
      aborted = undefined
      active = e
    } else if (e.event_name === 'bomb_abortdefuse' && active) {
      if (e.tick > active.tick) aborted = { beginTick: active.tick, abortTick: e.tick }
      active = undefined
    }
  }
  return { active, interruptions }
}

// Optional blowTick must be supplied from an observed C4 deadline in the
// same tick clock. A plant event alone does not establish the timer setting.
function margin(plant, done) {
  const deadlines = new Set([plant?.blowTick, done.blowTick].filter((t) => t != null))
  const [deadline] = deadlines
  return deadlines.size === 1 && Number.isSafeInteger(deadline) && deadline >= done.tick
    ? deadline - done.tick
    : null
}

export function objectiveBeat(events, player, live, result) {
  if (!player || result?.winner !== 3 || live?.is_warmup_period || result.is_warmup_period) return null
  const round = events
    .filter((e) => !e.is_warmup_period && e.tick >= live.tick && e.tick <= result.tick)
    .sort((a, b) => a.tick - b.tick)
  const done = round.find((e) => e.event_name === 'bomb_defused' && e.user_steamid === player)
  if (
    !done ||
    (done.user_team_num != null && done.user_team_num !== 3) ||
    round.some((e) => e.event_name === 'bomb_exploded')
  )
    return null
  const plant = round.filter((e) => e.event_name === 'bomb_planted' && e.tick <= done.tick).at(-1)
  if (plant?.site != null && done.site != null && plant.site !== done.site) return null
  const death = round.find((e) => e.event_name === 'player_death' && e.user_steamid === player)
  if (death && death.tick <= done.tick) return null
  const action = round.filter((e) => e.tick >= (plant?.tick ?? live.tick) && e.tick <= done.tick)
  const { active, interruptions } = attempts(action.filter((e) => e.user_steamid === player))

  // If begin is missing, retain a conservative lead-in without claiming
  // a measured start time or inferring kit possession from elapsed time.
  const first = interruptions[0]?.beginTick ?? active?.tick ?? done.tick - 10 * rate
  const fights = action.filter(
    (e) =>
      e.tick >= first - 4 * rate &&
      e.event_name === 'player_death' &&
      e.attacker_steamid === player &&
      e.user_team_num === 2,
  )
  const shots = action.filter(
    (e) =>
      e.tick >= first - 4 * rate &&
      e.event_name === 'weapon_fire' &&
      e.user_steamid === player &&
      !/knife|bayonet/.test(e.weapon),
  )
  const lead = Math.min(first, fights[0]?.tick ?? first, shots[0]?.tick ?? first)
  const id = done.user_user_id ?? active?.user_user_id
  const marginTicks = margin(plant, done)
  return {
    kind: 'defuse',
    slot: Number.isInteger(id) && id >= 0 ? id + 1 : null,
    start: Math.max(live.tick, lead - 80),
    end: Math.min(result.tick + 96, death?.tick ?? Infinity),
    tick: done.tick,
    beginTick: active?.tick ?? null,
    plantTick: plant?.tick ?? null,
    hasKit: typeof active?.haskit === 'boolean' ? active.haskit : null,
    interrupted: interruptions.length > 0,
    interruptions,
    fightTicks: fights.map((e) => e.tick),
    marginTicks,
    tight: marginTicks === null ? null : marginTicks <= rate,
  }
}
