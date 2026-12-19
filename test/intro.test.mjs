import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { direct } from '../scripts/director.mjs'
import { render } from '../scripts/render.mjs'

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args])

test(
  'camera replaces only the planned prefix, keeping gunshot timing and POV sound throughout',
  {
    skip: process.env.CS2_TEST_FFMPEG !== '1',
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'cs2-intro-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const plan = direct(
      {
        mode: 'auto',
        fps: 60,
        tickRate: 64,
        frames: 120,
        dropFrame: 75,
        selected: [
          {
            spans: [{ start: 100, end: 228 }],
            hits: [{ weapon: 'awp', front: true, setupTick: 164, fire: 180, tick: 180 }],
          },
        ],
        clips: [{ id: 'p1_1', start: 100, end: 228, at: 0, frames: 120, impacts: [75] }],
      },
      5,
    )
    assert.equal(plan.slowCandidate.at, 75)
    assert.equal(plan.clips[0].camera.frames, 40)

    // A black POV with a single flash and a left-channel tone. The alternative
    // is white and deliberately overlong with a different tone on the right.
    mkdirSync(join(dir, 'p1_1'))
    mkdirSync(join(dir, 'angles'))
    function take(dest, video, stereo) {
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        video,
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='" + stereo + "':s=48000:d=2",
        '-shortest',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        dest,
      )
    }
    take(
      join(dir, 'p1_1', 'screen.mp4'),
      "color=black:s=192x108:r=60:d=2,drawbox=color=white:t=fill:enable='eq(n,75)'",
      '0.4*sin(2*PI*750*t)|0',
    )
    take(join(dir, 'angles', 'p1_1.mp4'), 'color=white:s=192x108:r=300:d=1', '0|0.4*sin(2*PI*1500*t)')
    const path = join(dir, 'silence.wav')
    ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=4', path)
    render(dir, plan, { path })

    const timeline = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'))
    assert.equal(timeline.clips[0].cameraUsed, true)
    assert.equal(timeline.assessment.reason, 'low-fps')
    assert.equal(timeline.music.method, 'game-only')
    assert.equal(timeline.frames, 120)
    assert.equal(timeline.dropFrame, 75)

    const movie = join(dir, 'highlights.mp4')
    const gray = ffmpeg(
      '-i',
      movie,
      '-vf',
      'scale=1:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    )
    assert.equal(gray.length, 120)
    for (const [i, y] of gray.entries()) {
      assert.ok(i < 40 || i === 75 ? y > 220 : y < 30, 'unexpected luma ' + y + ' at frame ' + i)
    }
    const pcm = ffmpeg('-i', movie, '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1')
    assert.ok(pcm.length >= 120 * 800 * 4)
    for (let f = 1; f < 119; f++) {
      let left = 0,
        right = 0
      for (let j = f * 800 * 4; j < (f + 1) * 800 * 4; j += 4) {
        left += Math.abs(pcm.readInt16LE(j))
        right += Math.abs(pcm.readInt16LE(j + 2))
      }
      assert.ok(left / 800 > 3000, 'lost POV sound at frame ' + f)
      assert.ok(right / 800 < 150, 'leaked alternate audio at frame ' + f)
    }
  },
)
