import { utilityContext } from './utility.mjs'
import { gunContext, collateral } from './gunplay.mjs'

const pistol = new Set([
  'deagle',
  'revolver',
  'glock',
  'usp_silencer',
  'hkp2000',
  'elite',
  'p250',
  'fiveseven',
  'tec9',
  'cz75a',
])
const closeup = (weapon) => /^(knife($|_)|bayonet$|taser$)/.test(weapon)

// Store the preceding event, not a guess at what the player saw or intended.
export function withContext(h, kill, events, player, liveTick) {
  const sameRound = events.filter((e) => e.tick >= liveTick && e.tick <= h.tick)
  const util = utilityContext(sameRound, player, kill)
  const trade = sameRound.findLast(
    (e) =>
      e.event_name === 'player_death' &&
      e.tick < h.tick &&
      h.tick - e.tick <= 160 &&
      e.attacker_steamid === kill.user_steamid &&
      e.user_steamid &&
      e.user_steamid !== player &&
      e.user_team_num === kill.attacker_team_num &&
      e.attacker_team_num === kill.user_team_num,
  )
  const switchInfo = pistol.has(h.weapon) ? gunContext(sameRound, player, kill) : {}
  const group = collateral(sameRound, player, kill)
  const hp = kill.attacker_health
  const jump =
    (kill.attackerinair === true || kill.attacker_is_airborne === true) &&
    sameRound.some(
      (e) =>
        e.event_name === 'weapon_fire' &&
        e.user_steamid === player &&
        e.tick === h.tick &&
        e.user_is_airborne === true,
    )
      ? sameRound.findLast(
          (e) => e.event_name === 'player_jump' && e.user_steamid === player && h.tick - e.tick <= 64,
        )
      : null
  const evidence = {
    ...(util && { util }),
    ...(trade && { tradeTick: trade.tick }),
    ...switchInfo,
    ...(group && { collateral: group }),
    ...(Number.isInteger(hp) && hp > 0 && hp <= 15 && { lowHP: hp }),
    ...(jump && { jumpTick: jump.tick }),
  }
  const startOfAction = Math.min(
    h.setupTick,
    util?.setupTick ?? Infinity,
    trade?.tick ?? Infinity,
    switchInfo.switchTick ?? Infinity,
    jump?.tick ?? Infinity,
  )
  let lead = 80,
    tail = 64
  if (h.smoke || h.blind || h.penetrated) {
    lead = 120
    tail = 92
  }
  if (closeup(h.weapon)) {
    lead = 156
    tail = 80
  }
  if (evidence.lowHP) lead = Math.max(lead, 112)
  if (h.noScope || jump) tail = Math.max(tail, 80)
  if (group) tail = Math.max(tail, 108)
  const setupLead = trade || jump || switchInfo.switchTick ? 48 : util ? 38 : 29
  return {
    ...h,
    ...evidence,
    start: Math.max(liveTick, Math.min(h.start, h.fire - lead, startOfAction - setupLead)),
    setupTick: startOfAction,
    tail,
  }
}

// With no credited kills, a confirmed flash assist can still be the play.
// The optional team view changes the picture, never the kill attribution.
export function supportBeat(events, player, live, death) {
  for (const kill of events) {
    if (
      kill.event_name !== 'player_death' ||
      kill.assister_steamid !== player ||
      ![2, 3].includes(kill.user_team_num) ||
      kill.user_team_num === kill.attacker_team_num ||
      !Number.isInteger(kill.assister_user_id) ||
      kill.assister_user_id < 0
    )
      continue
    const util = utilityContext(events, player, kill)
    if (util?.kind !== 'flash-assist' || death?.tick <= kill.tick + 18) continue
    const end = Math.min(kill.tick + 80, death?.tick ?? Infinity)
    const partner = kill.attacker_user_id
    const usable =
      Number.isInteger(partner) &&
      partner >= 0 &&
      partner !== kill.assister_user_id &&
      util.effectTick - util.setupTick >= 36 &&
      !events.some(
        (e) =>
          e.event_name === 'player_death' && e.user_steamid === kill.attacker_steamid && e.tick < end,
      )
    return {
      ...util,
      slot: kill.assister_user_id + 1,
      team: kill.assister_team_num,
      start: Math.max(live.tick, util.setupTick - 40),
      end,
      tick: kill.tick,
      ...(usable ? { handoff: { slot: partner + 1, tick: util.effectTick - 16 } } : {}),
    }
  }
}

// Single-kill exceptions must earn their place. Different types get separate
// slots, so another ordinary headshot cannot crowd out a new kind of story.
export function motif(h) {
  if (!h) return
  if (h.collateral) return 'collateral'
  if (h.util) return h.util.kind
  if (h.switchTick) return 'sidearm'
  if (h.jumpTick) return 'air'
  if (closeup(h.weapon)) return h.weapon === 'taser' ? 'taser' : 'knife'
  if (h.tradeTick) return 'trade'
  if (h.noScope) return 'noscope'
  if (h.blind) return 'blind'
  if (h.smoke) return 'smoke'
  if (h.penetrated) return 'penetration'
  if (h.lowHP) return 'low-hp'
}

export function bonus(hits) {
  return Math.max(
    0,
    ...hits.map((h) =>
      h.collateral
        ? 10
        : h.util?.chain.length > 1
          ? 8
          : h.util || h.switchTick || h.jumpTick || closeup(h.weapon)
            ? 5
            : h.tradeTick || h.lowHP
              ? 3
              : 0,
    ),
  )
}

const utilityNotes = {
  flash: '保留本人投闪、对手受闪和随后击杀，避免在爆点切视角',
  'teammate-flash': '队友闪光助攻，主角视角保留爆点前的架点和出枪',
  smoke: '先交代本人投烟位置，再看烟中开火与击杀栏',
  fire: '保留燃烧弹出手、伤害和收尾，展示道具与枪线的关系',
  he: '从投掷看到爆炸与命中，保留其间切枪或交火',
}

export function sceneIntent(hits) {
  const multi = hits.find((h) => h.collateral)
  if (multi)
    return [
      'collateral',
      '同一枪击杀 ' + multi.collateral + ' 人，保留完整枪线和击杀栏，只给一次音乐重音',
    ]
  const util = hits.find((h) => h.util)?.util
  if (util) {
    const text =
      util.chain.length > 1
        ? '多个道具先后作用于同一目标，从最早出手起实速保留'
        : utilityNotes[util.kind]
    return [['he', 'fire'].includes(util.kind) ? 'utility' : util.kind, text]
  }
  if (hits.some((h) => ['hegrenade', 'inferno'].includes(h.weapon)))
    return ['utility', '保留道具出手与命中之间的交火']
  const swap = hits.find((h) => h.switchTick)
  if (swap)
    return [
      'sidearm',
      swap.empty ? '主武器打空后手枪收尾，保留最后一发与换枪动作' : '保留主武器开火、切手枪和补杀',
    ]
  if (hits.some((h) => h.tradeTick)) return ['trade', '从队友倒下前开始，保留同一对手被补掉的全过程']
  if (
    hits.length > 1 &&
    hits.every((h) => pistol.has(h.weapon) && h.headshot && h.fired && h.fire === h.tick) &&
    hits.every((h, i) => !i || h.tick - hits[i - 1].tick > 18)
  )
    return ['pistol', '保留单点之间的停顿与回准，将各发命中交给配乐匹配']
  if (hits.length !== 1) return
  const [h] = hits
  if (h.blind) return ['blind', '保留致盲前的瞄点和视野变化，靠枪声和击杀栏交代结果']
  if (h.smoke) return ['smoke', '保留烟前定位与烟后击杀栏，不插透视镜头']
  if (h.penetrated) return ['penetration', '先给遮挡和瞄点，穿透后停留读击杀栏，不推测具体墙体']
  if (h.jumpTick) return ['air', '保留起跳、空中命中和随后反馈，不在腾空途中切镜']
  if (h.noScope) return ['noscope', '完整保留盲狙前后的视野，实速呈现未开镜命中']
  if (closeup(h.weapon)) return [motif(h), '保留逼近过程，压低配乐让出最后几步与出手声']
  if (h.lowHP) return ['low-hp', '命中时记录 ' + h.lowHP + ' HP，保留血量、来枪与回击，不裁 HUD']
}

export function mixSpace(clip) {
  const at = clip.at,
    end = at + clip.frames
  const point = clip.outcomeFrame ?? clip.impacts.at(-1)
  if (clip.replay || point == null) return
  const settings = {
    defuse: [6, 0.25],
    clutch: [2, 0.38],
    knife: [2.4, 0.24],
    taser: [1.6, 0.32],
    'low-hp': [1.5, 0.38],
    trade: [1.5, 0.6],
    blind: [1.6, 0.35],
    smoke: [1.3, 0.52],
    penetration: [1.3, 0.52],
    sidearm: [1.6, 0.5],
    'flash-assist': [2, 0.45],
    flash: [1.5, 0.55],
    'teammate-flash': [1.5, 0.55],
    utility: [1.6, 0.56],
  }
  const reason =
    clip.outcome === 'defuse'
      ? 'defuse'
      : clip.marks?.some((m) => m.kind === 'trade-loss')
        ? 'trade'
        : clip.treatment
  if (!settings[reason]) return
  const [seconds, gain] = settings[reason]
  const from = Math.max(at, point - Math.round(seconds * 60)),
    to = Math.min(end, point)
  if (to - from >= 16) return { from, to, gain, reason }
}

// The primary style can coexist with other facts. Preserve source ticks for
// recording and place the markers on the new output clock during conform.
export function markers(play, clip, hits) {
  const items = []
  function add(kind, tick) {
    if (!Number.isSafeInteger(tick) || tick < clip.start || tick >= clip.end) return
    if (!items.some((x) => x.kind === kind && x.tick === tick)) items.push({ kind, tick })
  }
  for (const h of hits) {
    if (clip.replay) {
      add('replay', h.tick)
      continue
    }
    add('trade-loss', h.tradeTick)
    add('jump', h.jumpTick)
    add('primary-shot', h.switchTick)
    if (h.util) {
      add('utility-setup', h.util.setupTick)
      add(h.util.kind === 'fire' ? 'burn' : h.util.kind, h.util.effectTick)
    }
    if (h.fired) add('fire', h.fire)
    if (h.lowHP) add('low-hp', h.tick)
    if (h.smoke) add('smoke-kill', h.tick)
    if (h.blind) add('blind-kill', h.tick)
    if (h.penetrated) add('penetration', h.tick)
    if (h.noScope) add('noscope', h.tick)
    if (h.collateral) add('collateral', h.tick)
  }
  if (!clip.replay) {
    const o = play.objective
    if (o) {
      for (const a of o.interruptions) {
        add('touch', a.beginTick)
        add('stop', a.abortTick)
        add('resume', a.resumeTick)
      }
      add('defusing', o.beginTick)
      add('defused', o.tick)
    }
    if (play.support) {
      add('utility-setup', play.support.setupTick)
      add('handoff', play.support.handoff?.tick)
      add('flash', play.support.effectTick)
      add('flash-assist', play.support.tick)
    }
  }
  return items.sort((a, b) => a.tick - b.tick)
}
