import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { alignMusic } from '../scripts/music.mjs'

const audio = { skip: !process.env.CS2_TEST_FFMPEG }
const plan = {
  frames: 180,
  dropFrame: 60,
  clips: [{ impacts: [60, 90, 120] }, { impacts: [150], replay: true }],
}

// Little-endian 8 kHz WAV with 30 ms clicks of known onset and amplitude.
function track(t, clicks, seconds = 5, tone = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'cs2-music-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'click track.wav')
  const wav = Buffer.alloc(44 + seconds * 16000)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16) // PCM header length
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // mono
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.writeUInt32LE(wav.length - 44, 40)
  wav.write('data', 36)
  const sine = (i) => Math.sin((i * Math.PI) / 4)
  if (tone) for (let i = 0; i < seconds * 8000; i++) wav.writeInt16LE(32767 * tone * sine(i), 44 + i * 2)
  for (const [time, volume] of clicks) {
    const offset = 44 + Math.round(time * 8000) * 2
    for (let i = 0; i < 240; i++) wav.writeInt16LE(32767 * volume * sine(i), offset + 2 * i)
  }
  writeFileSync(path, wav)
  return path
}

test(
  'a rigid music offset matches multiple hits within 50ms, ignoring replay and louder edge clicks',
  audio,
  (t) => {
    const path = track(t, [
      [0.2, 0.98],
      [1, 0.7],
      [2, 0.65],
      [2.515, 0.55],
      [3.015, 0.48],
      [3.5, 0.55],
      [4.8, 0.95],
    ])
    const before = structuredClone(plan)
    const result = alignMusic(path, plan)
    assert.deepEqual(plan, before)
    assert.equal(result.drop, 2)
    assert.equal(result.method, 'transient-match')
    assert.equal(result.confidence, 'high')
    assert.equal(result.onsetCount, 7)
    assert.equal(result.secondaryCount, 2)
    assert.deepEqual(result.matches, [
      { frame: 60, onset: 2, errorMs: 0 },
      { frame: 90, onset: 2.515, errorMs: 15 },
      { frame: 120, onset: 3.015, errorMs: 15 },
    ])
  },
)

test('a late cue can match earlier hits without double-counting clustered kills', audio, (t) => {
  const path = track(t, [
    [2.49, 0.5],
    [3.01, 0.5],
    [3.5, 0.85],
    [4.5, 0.95],
  ])
  const result = alignMusic(path, { ...plan, dropFrame: 120, clips: [{ impacts: [60, 90, 91, 120] }] })
  assert.equal(result.drop, 3.5)
  assert.equal(result.secondaryCount, 3)
  assert.deepEqual(
    result.matches.map((m) => m.errorMs),
    [0, -10, 10],
  )
})

test(
  'prefer an accented phrase entry after silence over comparable beats in a busy passage',
  audio,
  (t) => {
    const path = track(
      t,
      [0.8, 1, 1.2, 1.4, 3, 3.5].map((time) => [time, 0.7]),
    )
    const result = alignMusic(path, { ...plan, clips: [{ impacts: [60] }] })
    assert.equal(result.drop, 3)
    assert.equal(result.confidence, 'medium')
  },
)

test('short, silent, sustained and unusable music never produce fabricated cue points', audio, (t) => {
  assert.throws(() => alignMusic(track(t, [], 2), plan), /too short/)
  assert.throws(() => alignMusic(track(t, []), plan), /--drop/)
  assert.throws(() => alignMusic(track(t, [], 5, 0.3), plan), /--drop/)
  assert.throws(
    () =>
      alignMusic(
        track(t, [
          [0.1, 0.8],
          [0.4, 0.9],
          [4.8, 0.9],
        ]),
        plan,
      ),
    /lead-in/,
  )
})

test('cue outside the finished cut fails before decoding music', () => {
  assert.throws(() => alignMusic('unused.wav', { ...plan, dropFrame: 180 }), /dropFrame/)
})

test('attacks outside the trimmed music cannot count as secondary matches', audio, (t) => {
  const path = track(t, [
    [0.99, 0.4],
    [2, 0.9],
    [4.005, 0.4],
  ])
  const result = alignMusic(path, { ...plan, clips: [{ impacts: [0, 60, 179] }] })
  assert.deepEqual(result.matches, [{ frame: 60, onset: 2, errorMs: 0 }])
})
