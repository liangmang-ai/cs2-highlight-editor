import { cameraCue } from './angles.mjs'
import { sniper, clean } from './shots.mjs'
import { editTimeline } from './timeline.mjs'

function intent(play, clip, hits) {
  if (clip.replay) return ['reverse', '同一枪看对手的视野，保留回放标记']
  if (!hits.length) return ['result', '保留人数变化、目标操作或回合结果']
  if (play.converted || play.defused) return ['clutch', '保留决策、脚步与胜负，主视角实速']
  if (clip.pairedPOV)
    return [
      'reverse',
      '开枪前视角在 ' + hits[0].aim.ms + ' ms 内转过 ' + hits[0].aim.degrees + '°，实速后切对手回放',
    ]
  if (hits.some((h) => ['hegrenade', 'inferno'].includes(h.weapon)))
    return ['utility', '保留道具出手、飞行和命中']
  if (hits.some((h, i) => i && (h.tick - hits[i - 1].tick <= 96 || h.fire <= hits[i - 1].tick)))
    return ['burst', '连续交火保持实速和完整准星轨迹']
  if (hits.some(sniper)) return ['scope', '保留狙击定位、开火和命中反馈']
  if (hits.length > 1) return ['sequence', '两次交火间只压缩没有动作的短等待']
  return ['duel', '保留交火和命中反馈']
}

function quietGap(play, hits, clip) {
  if (!play.activity) return
  for (let i = 1; i < hits.length; i++) {
    const a = hits[i - 1].tick + 64
    const b = (hits[i].setupTick ?? hits[i].fire) - 64
    if (b - a < 80 || play.activity.some((t) => t > hits[i - 1].tick && t <= b + 32)) continue
    const from = Math.ceil(((a - clip.start) * 60) / 64)
    const to = Math.floor(((b - clip.start) * 60) / 64)
    return [{ from, to, speed: 1.2 }]
  }
}

// Source plan stays reusable. Optional slow motion is a candidate until the
// actual recording has passed a visibility check and a native frame-rate check.
export function direct(plan, seconds) {
  if (plan.mode !== 'auto') return plan
  let slow
  const settings = {}
  const clips = plan.clips.map((c, i) => {
    const play = plan.selected[Number(c.id.split('_')[0].slice(1)) - 1]
    const hits = play.hits.filter((h) => h.tick >= c.start && h.tick < c.end)
    const [treatment, reason] = intent(play, c, hits)
    const clip = { ...c, treatment, reason }
    const previous = plan.clips[i - 1]
    const crossing = previous && (previous.source !== clip.source || previous.round !== clip.round)
    const h = hits[0]
    if (i === 0 && h) {
      const camera = cameraCue(plan, clip)
      if (camera) clip.camera = camera
    }
    const changes = {}
    if (treatment === 'sequence') {
      const speeds = quietGap(play, hits, c)
      if (speeds) changes.speeds = speeds
      else clip.reason = '两段交火之间没有可确认的安全空档，保留实速'
    }
    if (
      crossing &&
      !previous.replay &&
      !play.paired &&
      !play.converted &&
      !play.defused &&
      h &&
      (h.setupTick ?? h.fire) - c.start >= 32 &&
      previous.impacts.length &&
      previous.at + previous.frames - previous.impacts.at(-1) >= 30
    ) {
      const before = plan.selected[Number(previous.id.split('_')[0].slice(1)) - 1]
      const mapChange = plan.sources?.[c.source]?.map !== plan.sources?.[previous.source]?.map
      const weaponChange = before.hits.at(-1).weapon !== h.weapon
      const busy =
        play.activity?.some((t) => t >= c.start && t < c.start + 24) ||
        before.activity?.some((t) => t >= previous.end - 24 && t < previous.end)
      if (!busy && (mapChange || weaponChange) && !before.converted && !before.defused && !before.paired)
        changes.dissolve = 8
    }
    if (Object.keys(changes).length) settings[c.id] = changes
    // Prefer an isolated sniper shot with known geometry. Never slow the first
    // pass of a comparison, or any part of a burst/utility/clutch.
    if (
      ['scope', 'duel'].includes(treatment) &&
      hits.length === 1 &&
      clean(h) &&
      !h.aim?.fast &&
      !play.paired &&
      (sniper(h) || (h.front && h.headshot && h.tick - h.fire <= 12)) &&
      c.frames - (c.impacts[0] - c.at) >= 24
    ) {
      const at = c.impacts[0] - c.at
      if (at >= 42 && (!clip.camera || at - 12 >= clip.camera.frames)) {
        const scope = sniper(h) && !h.noScope
        const score = scope ? (h.line ? 3 : 2) : 1
        if (!slow || slow.score <= score)
          slow = {
            id: c.id,
            at,
            score,
            scope,
            line: h.line,
            speeds: [
              { from: at - 12, to: at - 6, speed: 0.75 },
              { from: at - 6, to: at + 6, speed: 0.5 },
              { from: at + 6, to: at + 12, speed: 0.75 },
            ],
          }
      }
    }
    return clip
  })
  const auto = { clips: settings }
  const out = { ...plan, clips, auto, limitFrames: Math.floor(seconds * 60) }
  const normal = editTimeline(out, auto)
  if (slow && normal.frames + 16 <= out.limitFrames) {
    out.slowCandidate = slow
    const chosen = out.clips.find((c) => c.id === slow.id)
    chosen.reason += slow.scope ? '。录屏检查通过后慢放并推近狙击命中' : '。录屏检查通过后局部慢放'
  }
  return out
}

export function conform(plan, custom, checkSlow) {
  const edits = structuredClone(custom ?? plan.auto ?? {})
  const candidate = plan.slowCandidate
  let assessment
  if (!custom && candidate && checkSlow) {
    assessment = checkSlow(candidate)
    if (assessment.ok) {
      edits.clips[candidate.id] = { ...edits.clips[candidate.id], speeds: candidate.speeds }
    }
  }
  const result = editTimeline(plan, edits)
  if (result.frames > plan.limitFrames)
    throw Error('Edited duration exceeds --seconds. Shorten the edit or raise the budget.')
  if (assessment?.ok && candidate.scope) {
    const clip = result.clips.find((c) => c.id === candidate.id)
    clip.focus = { at: clip.impacts[0] - clip.at, frames: 40, zoom: 1.12 }
  }
  return { ...result, applied: edits, assessment }
}
