import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { render } from '../scripts/render.mjs'

test(
  'FFmpeg smoke test: separate WAV, blended 300fps, embedded audio, drop, two views and subtitles',
  {
    skip: !process.env.CS2_TEST_FFMPEG,
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'cs2-test-'))
    t.after(() => rmSync(dir, { force: true, recursive: true }))
    const clips = [
      { id: 'p1_1', frames: 45, at: 0 },
      { id: 'p1_2', frames: 45, at: 45, replay: true },
    ]
    for (const c of clips) mkdirSync(join(dir, c.id))
    const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', ...args])
    ffmpeg('-i', 'color=red:s=320x180:r=300:d=0.75', join(dir, 'p1_1', 'shot.mp4'))
    ffmpeg('-i', 'sine=duration=0.75', join(dir, 'p1_1', 'shot.wav'))
    ffmpeg(
      '-i',
      'color=blue:s=320x180:r=60:d=0.75',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=0.75',
      join(dir, 'p1_2', 'shot.mp4'),
    )
    const path = join(dir, 'song.wav')
    ffmpeg('-i', 'sine=duration=4', path)
    render(dir, { clips, frames: 90, mode: 'reverse', dropFrame: 18 }, { path, drop: 1 })
    const out = join(dir, 'highlights.mp4')
    const info = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out]),
    )
    assert.deepEqual(
      info.streams.map((s) => s.codec_name),
      ['h264', 'aac', 'mov_text'],
    )
    assert.equal(info.streams[0].nb_frames, '90')
    assert.equal(info.streams[0].has_b_frames, 0)
    assert.ok(existsSync(join(dir, 'review-001.jpg')))
    const subs = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-map', '0:s:0', '-f', 'srt', '-'], {
      encoding: 'utf8',
    })
    const label = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      out,
      '-vf',
      'crop=140:40:54:364,format=gray',
      '-f',
      'rawvideo',
      'pipe:1',
    ])
    assert.ok(!label.subarray(0, 45 * 140 * 40).some((x) => x > 200))
    assert.ok(
      label.subarray(45 * 140 * 40).some((x) => x > 200),
      'permanent replay label survives subtitle stripping',
    )
    assert.match(subs, /00:00:00,750 --> .*\n回放/)
  },
)
