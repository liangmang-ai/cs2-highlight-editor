// Source weapon names and item definition indices. Exclude utility, melee and
// multi-pellet guns even when a single weapon_fire coincides with two deaths.
const rifles = {
  ak47: 7,
  aug: 8,
  awp: 9,
  famas: 10,
  g3sg1: 11,
  galilar: 13,
  m4a1: 16,
  scar20: 38,
  sg556: 39,
  ssg08: 40,
  m4a1_silencer: 60,
}
const pistols = {
  deagle: 1,
  elite: 2,
  fiveseven: 3,
  glock: 4,
  tec9: 30,
  hkp2000: 32,
  p250: 36,
  usp_silencer: 61,
  cz75a: 63,
  revolver: 64,
}
const guns = {
  ...rifles,
  ...pistols,
  m249: 14,
  mac10: 17,
  p90: 19,
  mp5sd: 23,
  ump45: 24,
  bizon: 26,
  negev: 28,
  mp7: 33,
  mp9: 34,
}
const gun = (e) => (typeof e.weapon === 'string' ? e.weapon.replace(/^weapon_/, '') : '')
const opponent = (kill, player) =>
  player &&
  player !== '0' &&
  kill?.event_name === 'player_death' &&
  !kill.is_warmup_period &&
  Number.isSafeInteger(kill.tick) &&
  kill.tick >= 0 &&
  kill.attacker_steamid === player &&
  kill.user_steamid &&
  kill.user_steamid !== '0' &&
  player !== kill.user_steamid &&
  [2, 3].includes(kill.attacker_team_num) &&
  [2, 3].includes(kill.user_team_num) &&
  kill.user_team_num !== kill.attacker_team_num

// The caller supplies one live round. fire_bullets is optional, but contradictory
// or duplicate evidence must not be resolved by the order of parser records.
function shotAt(actions, tick, weapon, kill) {
  const same = actions.filter((e) => e.tick === tick)
  const fires = same.filter((e) => e.event_name === 'weapon_fire')
  const bullets = same.filter((e) => e.event_name === 'fire_bullets')
  if (fires.length !== 1 || gun(fires[0]) !== weapon || bullets.length > 1) return
  if (bullets.length && bullets[0].item_def_index !== guns[weapon]) return
  if (
    [...fires, ...bullets].some(
      (e) =>
        e.is_warmup_period ||
        (e.user_team_num != null && e.user_team_num !== kill.attacker_team_num) ||
        (e.total_rounds_played != null &&
          kill.total_rounds_played != null &&
          e.total_rounds_played !== kill.total_rounds_played),
    )
  )
    return
  return { fire: fires[0], bullet: bullets[0] }
}

export function gunContext(events, player, kill) {
  if (!opponent(kill, player) || !Object.hasOwn(pistols, gun(kill))) return {}
  const actions = events.filter(
    (e) =>
      e.user_steamid === player &&
      Number.isSafeInteger(e.tick) &&
      e.tick >= 0 &&
      e.tick <= kill.tick &&
      kill.tick - e.tick <= 64 * 1.6,
  )
  if (!shotAt(actions, kill.tick, gun(kill), kill)) return {}
  // Walk past any earlier shots from this same pistol. Never jump over a
  // different weapon, an unknown fire event, a reload or the player's death.
  const fires = actions.filter((e) => e.event_name === 'weapon_fire').sort((a, b) => b.tick - a.tick)
  const last = fires.find((e) => gun(e) !== gun(kill))
  if (!last || !Object.hasOwn(rifles, gun(last))) return {}
  const primary = gun(last)
  const shot = shotAt(actions, last.tick, primary, kill)
  if (!shot) return {}
  for (const e of actions) {
    if (e.tick < last.tick) continue
    if (['weapon_reload', 'player_death'].includes(e.event_name)) return {}
    if (e.tick === last.tick || e.tick === kill.tick) continue
    if (
      ['weapon_fire', 'fire_bullets'].includes(e.event_name) &&
      !shotAt(actions, e.tick, gun(kill), kill)
    )
      return {}
  }
  // demoparser2 exposes PRE-shot counts in weapon_fire and num_bullets_remaining.
  // Require a separate, matching POST-shot zero before calling a magazine empty.
  const empty =
    shot.fire.user_active_weapon_ammo === 1 &&
    shot.bullet?.num_bullets_remaining === 1 &&
    shot.bullet.user_active_weapon_ammo === 0
  // Editorial lead-in to the switch, not the time of an observed equip command.
  return { switchTick: last.tick, primary, empty }
}

export function collateral(events, player, kill) {
  if (!opponent(kill, player) || !Object.hasOwn(guns, gun(kill))) return null
  const same = events.filter((e) => e.tick === kill.tick)
  const victims = same.filter((e) => e.event_name === 'player_death' && e.attacker_steamid === player)
  if (
    victims.length < 2 ||
    victims.some(
      (e) =>
        !opponent(e, player) || e.attacker_team_num !== kill.attacker_team_num || gun(e) !== gun(kill),
    )
  )
    return null
  const ids = new Set(victims.map((e) => e.user_steamid))
  if (ids.size !== victims.length || !ids.has(kill.user_steamid)) return null
  const actions = same.filter((e) => e.user_steamid === player)
  return shotAt(actions, kill.tick, gun(kill), kill) ? ids.size : null
}
