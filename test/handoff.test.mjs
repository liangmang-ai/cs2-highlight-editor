import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { direct, conform } from '../scripts/director.mjs'
import { assemble, findPlays } from '../scripts/plan.mjs'
import { render } from '../scripts/render.mjs'
import { captureSessions, configs } from '../scripts/record.mjs'

function flash({ slot = 5, burst = 280, died = false } = {}) {
  const events = [
    { event_name: 'round_freeze_end', tick: 100, total_rounds_played: 2 },
    { event_name: 'weapon_fire', tick: 200, user_steamid: 'me', weapon: 'weapon_flashbang' },
    { event_name: 'flashbang_detonate', tick: burst, user_steamid: 'me' },
    {
      event_name: 'player_death',
      tick: 320,
      assistedflash: true,
      attacker_steamid: 'partner',
      attacker_user_id: slot,
      attacker_team_num: 3,
      assister_steamid: 'me',
      assister_user_id: 1,
      assister_team_num: 3,
      user_steamid: 'other',
      user_user_id: 7,
      user_team_num: 2,
    },
    ...(died ? [{ event_name: 'player_death', tick: 350, user_steamid: 'partner' }] : []),
    { event_name: 'round_end', tick: 590, winner: 3 },
  ]
  const plays = findPlays(events, [], 'me', 'auto').map((p) => ({ ...p, source: 0 }))
  return direct({ ...assemble(plays, 10, 'auto'), sources: [{ map: 'test' }] }, 10)
}

test('same source ticks and different observation slots for flash setup and team finish', () => {
  const plan = flash()
  const sessions = captureSessions(plan)
  assert.equal(sessions.length, 2)
  const [a, b] = sessions.map((s) => s.clips[0])
  assert.deepEqual([a.start, a.end, a.slot], [160, 400, 2])
  assert.deepEqual([b.start, b.end, b.slot], [160, 400, 6])
  assert.match(configs('test', 'clips', [b])['test_p1_1_team_start.cfg'], /spec_player 6/)
  assert.equal(plan.selected[0].hits.length, 0)
  assert.equal(conform(plan).clips[0].marks.find((m) => m.kind === 'handoff').frame, 98)
  for (const args of [{ slot: 1 }, { slot: null }, { died: true }, { burst: 230 }]) {
    const fallback = flash(args)
    assert.equal(captureSessions(fallback).length, 1)
    assert.equal(fallback.clips[0].handoff, undefined)
  }
})

test(
  'decoded team view replaces the suffix only and retains one audio bus, with single-POV fallback',
  { skip: process.env.CS2_TEST_FFMPEG !== '1' },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'cs2-handoff-'))
    t.after(() => rmSync(root, { force: true, recursive: true }))
    const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args])
    for (const withTeam of [true, false]) {
      const dir = join(root, String(withTeam))
      const plan = flash()
      for (const c of captureSessions(plan).slice(0, withTeam ? 2 : 1)) {
        const { id, slot } = c.clips[0],
          main = slot === 2
        mkdirSync(join(dir, id), { recursive: true })
        ff(
          '-f',
          'lavfi',
          '-i',
          'color=c=' + (main ? 'black' : '0x909090') + ':s=320x180:r=60:d=3.75',
          '-f',
          'lavfi',
          '-i',
          main
            ? "aevalsrc='0.2*sin(2*PI*500*t)|0':s=48000:d=3.75"
            : "aevalsrc='0|0.3*sin(2*PI*800*t)':s=48000:d=3.75",
          join(dir, id, 'test.mp4'),
        )
      }
      render(dir, plan)
      const timeline = JSON.parse(readFileSync(join(dir, 'timeline.json')))
      const [c] = timeline.clips
      assert.equal(c.handoffUsed, withTeam)
      assert.equal(timeline.frames, 225)
      assert.equal(timeline.dropFrame, 150)
      assert.deepEqual(c.impacts, [])
      const path = join(dir, 'highlights.mp4')
      const pixels = ff(
        '-i',
        path,
        '-vf',
        'scale=1:1:flags=area,format=gray',
        '-f',
        'rawvideo',
        'pipe:1',
      )
      assert.equal(pixels.length, 225)
      assert.ok(pixels.subarray(0, 98).every((p) => p < 10))
      assert.ok(pixels.subarray(98).every((p) => (withTeam ? p > 120 : p < 10)))
      const audio = ff(
        '-i',
        path,
        '-ss',
        '2.2',
        '-t',
        '0.5',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-f',
        's16le',
        'pipe:1',
      )
      let l = 0,
        r = 0
      for (let i = 0; i < audio.length; i += 4) {
        l += Math.abs(audio.readInt16LE(i))
        r += Math.abs(audio.readInt16LE(i + 2))
      }
      assert.ok(l > 1e6 && r < l * 0.01)
    }
  },
)
