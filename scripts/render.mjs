import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readdirSync, writeFileSync } from 'node:fs'

function probe(path) {
  return JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
      encoding: 'utf8',
    }),
  )
}

function inputs(dir, c) {
  if (!/^p\d+_\d+$/.test(c.id) || !Number.isSafeInteger(c.frames) || c.frames < 1)
    throw Error('Invalid clip')
  const folder = join(dir, c.id)
  const paths = readdirSync(folder, { recursive: true }).map((p) => join(folder, p))
  const videos = paths.filter((p) => /\.(mp4|mkv|avi|mov)$/i.test(p))
  const wav = paths.filter((p) => /\.wav$/i.test(p))
  if (videos.length !== 1 || wav.length > 1)
    throw Error('Expected one capture and at most one WAV in ' + folder)
  const info = probe(videos[0])
  const video = info.streams.find((s) => s.codec_type === 'video')
  const audio = (wav.length ? probe(wav[0]) : info).streams.find((s) => s.codec_type === 'audio')
  if (!video || !audio) throw Error('Missing video or gunshot audio in ' + folder)
  const [n, d] = video.avg_frame_rate.split('/').map(Number)
  const duration = Number(video.duration ?? info.format.duration)
  if (
    !Number.isFinite(duration) ||
    Math.abs(duration - c.frames / 60) > 0.09 ||
    (audio.duration && Math.abs(Number(audio.duration) - duration) > 0.12)
  ) {
    throw Error('Capture timing mismatch in ' + folder + ' (check tick offsets, fps and WAV)')
  }
  return { paths: [...videos, ...wav], blend: n / d >= 295 }
}

export function render(dir, plan, music) {
  const args = ['-v', 'error', '-nostdin', '-n', '-filter_complex_threads', '4']
  const filters = []
  let index = 0
  const pairs = []
  for (const [i, c] of plan.clips.entries()) {
    const { paths, blend } = inputs(dir, c)
    const v = index
    for (const path of paths) {
      args.push('-threads', '2', '-i', path)
      index++
    }
    const mix = blend ? "tmix=frames=5:weights='1 2 4 2 1'," : ''
    // Round every clip to the same number of video frames and 800-sample audio blocks.
    filters.push(
      '[' +
        v +
        ':v:0]setpts=PTS-STARTPTS,' +
        mix +
        'fps=60,scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.1,trim=end_frame=' +
        c.frames +
        ',setpts=N/(60*TB)[v' +
        i +
        ']',
    )
    filters.push(
      '[' +
        (index - 1) +
        ':a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=' +
        c.frames * 800 +
        ',asetpts=N/SR/TB,highpass=f=75,afade=t=in:d=0.008,afade=t=out:st=' +
        Math.max(0, c.frames / 60 - 0.015) +
        ':d=0.015[a' +
        i +
        ']',
    )
    pairs.push('[v' + i + '][a' + i + ']')
  }
  filters.push(pairs.join('') + 'concat=n=' + pairs.length + ':v=1:a=1[video][game]')
  let bus = '[game]'
  if (music) {
    const offset = Math.round(music.drop * 48000) - plan.dropFrame * 800
    if (Number(probe(music.path).format.duration) * 48000 < plan.frames * 800 + offset)
      throw Error('BGM too short after drop alignment')
    args.push('-i', music.path)
    filters.push(
      '[' +
        index +
        ':a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=start_sample=' +
        Math.max(0, offset) +
        ',asetpts=N/SR/TB,adelay=' +
        Math.max(0, -offset) +
        'S:all=1,volume=0.45,afade=t=out:st=' +
        Math.max(0, plan.frames / 60 - 0.4) +
        ':d=0.4[bgm]',
      '[game]asplit=2[dry][key]',
      '[bgm][key]sidechaincompress=threshold=0.06:ratio=2.4:attack=8:release=140[duck]',
      '[dry][duck]amix=inputs=2:duration=first:normalize=0[mixed]',
    )
    bus = '[mixed]'
  }
  const subtitles = []
  if (plan.mode === 'reverse') {
    const stamp = (frame) =>
      new Date(Math.round((frame * 1000) / 60)).toISOString().slice(11, 23).replace('.', ',')
    const cues = plan.clips.map((c, i) =>
      [
        i + 1,
        stamp(c.at) + ' --> ' + stamp(c.at + c.frames),
        c.replay ? '回放 · 对手视角 / REPLAY' : '第一视角 / POV',
      ].join('\n'),
    )
    const file = join(dir, 'perspective.srt')
    writeFileSync(file, cues.join('\n\n') + '\n')
    args.push('-i', file)
    subtitles.push(
      '-map',
      index + Number(Boolean(music)) + ':s:0',
      '-c:s',
      'mov_text',
      '-disposition:s:0',
      'default',
    )
  }
  filters.push(bus + 'alimiter=limit=0.8:level=0:latency=1[audio]')
  const target = join(dir, 'highlights.mp4')
  const graph = join(dir, 'filters.txt')
  writeFileSync(graph, filters.join(';\n'))
  execFileSync(
    'ffmpeg',
    [
      ...args,
      '-filter_complex_script',
      graph,
      '-map',
      '[video]',
      '-map',
      '[audio]',
      ...subtitles,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-profile:v',
      'main',
      '-level',
      '4.2',
      '-crf',
      '17',
      '-maxrate',
      '18M',
      '-bufsize',
      '36M',
      '-bf',
      '0',
      '-g',
      '60',
      '-fps_mode',
      'cfr',
      '-r',
      '60',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '320k',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      target,
    ],
    { stdio: 'inherit' },
  )
  const info = probe(target)
  const v = info.streams.find((s) => s.codec_type === 'video')
  const a = info.streams.find((s) => s.codec_type === 'audio')
  if (
    Number(v.nb_frames) !== plan.frames ||
    v.avg_frame_rate !== '60/1' ||
    !a ||
    Math.abs(Number(a.duration) - plan.frames / 60) > 0.04
  ) {
    throw Error('Check output frame count and A/V sync')
  }
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-nostdin',
    '-n',
    '-i',
    target,
    '-vf',
    'fps=1,scale=320:180,tile=5x6',
    '-q:v',
    '3',
    join(dir, 'review-%03d.jpg'),
  ])
  console.log(target, v.nb_frames, 'frames. Check POV, gunshots and review sheets before delivery.')
}
