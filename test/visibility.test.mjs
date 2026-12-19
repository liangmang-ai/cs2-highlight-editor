import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspectSlow } from '../scripts/visibility.mjs'

test('slow-motion check requires a full window around a finite source time', () => {
  for (const seconds of [0, 0.24, NaN, Infinity]) assert.equal(inspectSlow('unused', seconds).ok, false)
})

test(
  'center crop rejects flash, blank, frozen, post-shot cover and cuts',
  {
    skip: process.env.CS2_TEST_FFMPEG !== '1',
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'cs2-visibility-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'check.mkv')
    assert.equal(inspectSlow(file, 0.5).reason, 'decode-failed')
    function shot(filter) {
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=320x180:r=60:d=1',
        '-vf',
        filter,
        '-c:v',
        'ffv1',
        file,
      ])
      return inspectSlow(file, 0.5)
    }
    assert.equal(shot('null').ok, true)
    assert.equal(inspectSlow(file, 0.85).reason, 'short-window')
    const crop = 'drawbox=x=80:y=45:w=160:h=90:t=fill:color='
    assert.equal(shot(crop + "white:enable='between(t,0.48,0.52)'").reason, 'flash')
    assert.equal(shot(crop + 'black').reason, 'black')
    assert.equal(shot(crop + 'gray').reason, 'low-texture')
    assert.equal(shot(crop + "gray:enable='gte(t,0.55)'").reason, 'possible-cover')
    assert.equal(shot("negate=enable='gte(t,0.55)'").reason, 'scene-change')
    assert.equal(shot('trim=end_frame=20,tpad=stop_mode=clone:stop_duration=0.7').reason, 'frozen')
  },
)

test(
  'a fractional kill tick selects the nearest original frame, including the window edges',
  { skip: process.env.CS2_TEST_FFMPEG !== '1' },
  async (t) => {
    const { readWindow } = await import('../scripts/frames.mjs')
    const dir = mkdtempSync(join(tmpdir(), 'cs2-native-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const path = join(dir, 'native.mp4')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=32:d=2',
      '-c:v',
      'libx264',
      path,
    ])
    const file = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        path,
        '-vf',
        'scale=320:180:flags=area,format=gray',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { maxBuffer: 5e6 },
    )
    const t0 = 69 / 64
    const { frames, times } = readWindow(path, t0)
    for (const [i, f] of frames.entries()) {
      const n = Math.round((t0 + (i - 6) / 24) * 32)
      assert.equal(t0 + times[i], n / 32)
      assert.ok(f.equals(file.subarray(n * 57600, (n + 1) * 57600)))
    }
    assert.equal(readWindow(path, t0, join(dir, 'missing.onnx')).error, 'model-failed')
  },
)
