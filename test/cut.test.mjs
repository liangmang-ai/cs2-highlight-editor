import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { render } from '../scripts/render.mjs'

const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { maxBuffer: 2 ** 21 })

function starts(values, threshold) {
  const frames = []
  for (let i = 0; i < values.length; i++) {
    if (values[i] > threshold && !(values[i - 1] > threshold)) frames.push(i)
  }
  return frames
}

// Decode stereo rather than trusting container timestamps. A click on the left
// marks each source flash. The right channel isolates the single music accent.
function audioStarts(pcm, channel) {
  const levels = new Float64Array(Math.floor(pcm.length / 3200))
  for (let i = 0; i < levels.length; i++) {
    for (let j = 0; j < 800; j++) {
      levels[i] += Math.abs(pcm.readInt16LE((i * 800 + j) * 4 + channel * 2)) / (32768 * 800)
    }
  }
  return starts(levels, 0.01)
}

test(
  'mixed hard cuts and dissolve retain retimed flashes, game clicks and music sync',
  {
    skip: process.env.CS2_TEST_FFMPEG !== '1',
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'cs2-cut-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const clips = ['101010', '909090', '202020', '707070'].map((color, i) => {
      const id = 'p' + (i + 1) + '_1'
      const folder = join(dir, id)
      mkdirSync(folder)
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=c=0x' +
          color +
          ":s=192x108:r=300:d=1,drawbox=color=white:t=fill:enable='between(n,150,159)'",
        join(folder, 'screen.mp4'),
      )
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='0.45*sin(2*PI*900*t)*between(t,0.50,0.52)|0':s=48000:d=1",
        join(folder, 'shot.wav'),
      )
      return { id, source: 0, round: i + 1, at: i * 60, frames: 60, impacts: [i * 60 + 30] }
    })
    const path = join(dir, 'music.wav')
    ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0|0.6*sin(2*PI*1600*t)*between(t,3,3.02)':s=48000:d=6", path)

    const plan = { mode: 'montage', fps: 60, frames: 240, dropFrame: 30, clips }
    const edits = {
      clips: {
        p1_1: { speeds: [{ from: 24, to: 36, speed: 0.5 }] },
        p2_1: { speeds: [{ from: 0, to: 18, speed: 1.5 }] },
        p3_1: { dissolve: 8 },
      },
      cue: { clip: 'p3_1', impact: 1 },
    }
    render(dir, plan, { path, drop: 3 }, edits)

    // 72 frames, then 54, then 60 overlapping by 8, then 60 with a hard cut.
    const expected = [36, 96, 148, 208]
    const timeline = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'))
    assert.equal(timeline.frames, 238)
    assert.equal(timeline.dropFrame, 148)
    assert.equal(timeline.music.method, 'manual')
    assert.equal(timeline.music.drop, 3)
    assert.deepEqual(
      timeline.clips.map((c) => c.at),
      [0, 72, 118, 178],
    )
    assert.deepEqual(
      timeline.clips.flatMap((c) => c.impacts),
      expected,
    )

    const movie = join(dir, 'highlights.mp4')
    const luma = ffmpeg(
      '-i',
      movie,
      '-vf',
      'scale=1:1:flags=area,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    )
    assert.equal(luma.length, 238)
    assert.ok(luma[71] < 40 && luma[72] > 120, 'first hard cut')
    assert.ok(luma[122] > 50 && luma[122] < 125, 'dissolve midpoint')
    assert.ok(luma[177] < 50 && luma[178] > 90, 'last hard cut')

    const pcm = ffmpeg('-i', movie, '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1')
    // Catch the first blended flash frame, above all four unlit backgrounds.
    const flashes = starts(luma, 180)
    const clicks = audioStarts(pcm, 0)
    const music = audioStarts(pcm, 1)
    t.diagnostic(JSON.stringify({ flashes, clicks, music }))
    assert.equal(flashes.length, 4, JSON.stringify(flashes))
    assert.ok(luma.subarray(31, 44).filter((x) => x > 180).length >= 3, 'half-speed flash is extended')
    assert.equal(clicks.length, 4, JSON.stringify(clicks))
    assert.equal(music.length, 1, JSON.stringify(music))
    for (const [i, frame] of expected.entries()) {
      const markers = [frame, flashes[i], clicks[i]]
      if (frame === timeline.dropFrame) markers.push(music[0])
      assert.ok(Math.max(...markers) - Math.min(...markers) <= 1, 'marker frames ' + markers.join(', '))
    }
  },
)
