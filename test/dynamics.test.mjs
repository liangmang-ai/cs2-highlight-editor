import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { musicEnvelope } from '../scripts/dynamics.mjs'

test('unmarked clips and unity gain preserve the original BGM filter', () => {
  assert.equal(musicEnvelope([]), 'volume=0.45')
  assert.equal(musicEnvelope([{}, { space: { from: 0, to: 10, gain: 1 } }]), 'volume=0.45')
})

test('only validated numbers enter the music filter graph', () => {
  const space = { from: 24, to: 66, gain: 0.32, reason: "[game]';volume=0" }
  const filter = musicEnvelope([{ space }])
  assert.doesNotMatch(filter, /(^,|,$|game|;)/)
  for (const bad of [
    { from: -1 },
    { to: 24 },
    { to: 25.5 },
    { from: '0' },
    { gain: NaN },
    { gain: -1 },
    { gain: 1.1 },
    { gain: '0.3' },
  ]) {
    assert.throws(() => musicEnvelope([{ space: { ...space, ...bad } }]), /Invalid BGM space/)
  }
})

test(
  'stereo music ramps down once, returns by the outcome and preserves the tail',
  {
    skip: !process.env.CS2_TEST_FFMPEG,
  },
  () => {
    const filter = musicEnvelope([
      { at: 18, space: { from: 24, to: 66, gain: 0.32, reason: 'defuse' } },
      { space: { from: 36, to: 52, gain: 0.6 } },
      { space: { from: 76, to: 80, gain: 0 } },
    ])
    // Include an initial soundtrack delay, like the render bus for an early drop.
    const input = Buffer.alloc((90 * 800 + 37) * 8)
    for (let i = 0; i < input.length; i += 8) {
      input.writeFloatLE(0.5, i)
      input.writeFloatLE(-0.25, i + 4)
    }
    const output = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-f',
        'f32le',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-i',
        'pipe:0',
        '-af',
        'asetpts=N/SR/TB,adelay=4000S:all=1,' + filter,
        '-f',
        'f32le',
        'pipe:1',
      ],
      { input },
    )
    assert.equal(output.length, input.length + 4000 * 8)
    function check(frame, gain) {
      for (const [channel, level] of [0.5, -0.25].entries()) {
        const value = output.readFloatLE(frame * 800 * 8 + channel * 4)
        assert.ok(Math.abs(value - level * 0.45 * gain) < 1e-6, `frame ${frame}, value ${value}`)
      }
    }
    check(2, 0)
    check(24, 1)
    check(28, 0.66)
    check(32, 0.32)
    check(44, 0.32) // overlapping cues do not multiply
    check(58, 0.32)
    check(62, 0.66)
    check(66, 1)
    check(77, 0.5)
    check(78, 0)
    check(80, 1)
  },
)
