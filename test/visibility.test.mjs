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
