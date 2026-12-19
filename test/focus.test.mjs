import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { direct } from '../scripts/director.mjs'
import { render } from '../scripts/render.mjs'

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args])
test(
  'scope ramps around the hit, restores full HUD and keeps the automatic music cue in sync',
  { skip: process.env.CS2_TEST_FFMPEG !== '1' },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'cs2-focus-'))
    t.after(() => rmSync(dir, { force: true, recursive: true }))
    const plan = direct(
      {
        mode: 'auto',
        fps: 60,
        frames: 120,
        dropFrame: 75,
        selected: [{ hits: [{ tick: 180, fire: 180, setupTick: 150, weapon: 'awp', front: true }] }],
        clips: [{ id: 'p1_1', start: 100, end: 228, at: 0, frames: 120, impacts: [75] }],
      },
      5,
    )
    mkdirSync(join(dir, 'p1_1'))
    const path = join(dir, 'song.wav')
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=120:d=2,drawbox=x=0:w=80:h=ih:t=fill:color=black,drawbox=x=32:w=4:h=ih:t=fill:color=white',
      '-f',
      'lavfi',
      '-i',
      'sine=d=2',
      join(dir, 'p1_1', 'source.mp4'),
    )
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='if(lt(mod(t,0.5),0.025),0.6*sin(2*PI*900*t),0)':s=48000:d=6",
      path,
    )
    render(dir, plan, { path })
    const timeline = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'))
    assert.equal(timeline.assessment.reason, 'pass')
    assert.equal(timeline.music.method, 'transient-match')
    assert.equal(timeline.music.matches[0].frame, 83)
    assert.equal(timeline.clips[0].focus.at, 83)
    const left = ffmpeg(
      '-i',
      join(dir, 'highlights.mp4'),
      '-vf',
      'crop=320:120:0:450,scale=160:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    )
    assert.equal(left.length, 160 * 136)
    function stripe(f) {
      const row = left.subarray(f * 160, (f + 1) * 160)
      return row.findIndex((x) => x > 180) * 2
    }
    assert.ok(Math.abs(stripe(0) - 192) <= 4)
    assert.ok(Math.abs(stripe(83) - 100) <= 5)
    assert.equal(stripe(0), stripe(126))
  },
)
