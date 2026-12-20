import { usesPhraseTiming } from './profiles.mjs'
import { cameraTrim, cutReport } from './rhythm.mjs'
import { approveReverse } from './creator.mjs'
import { reviewPage } from './review.mjs'
import { score } from './score.mjs'
import { cover } from './cover.mjs'
import { finish, tracer } from './finish.mjs'
import { musicEnvelope, musicEnding } from './dynamics.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { focusFilter, replayLabel } from './detail.mjs'
import { conform } from './director.mjs'
import { alignMusic } from './music.mjs'
import { inspectShot } from './vision.mjs'
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'

function probe(path) {
  return JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
      encoding: 'utf8',
    }),
  )
}

function inputs(dir, c) {
  if (!/^p\d+_\d+(_team)?$/.test(c.id) || !Number.isSafeInteger(c.frames) || c.frames < 1)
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
  const extra=c.audioTailFrames??0
  if (!Number.isSafeInteger(extra) || extra<0 || extra>180 || (extra && wav.length!==1))
    throw Error('Expected a separate WAV and at most 3 s of extra victory audio')
  if (
    !Number.isFinite(duration) ||
    Math.abs(duration - c.frames / 60) > 0.09 ||
    (audio.duration && Math.abs(Number(audio.duration) - duration - extra/60) > 0.12)
  ) {
    throw Error('Capture timing mismatch in ' + folder + ' (check tick offsets, fps and WAV)')
  }
  return { paths: [...videos, ...wav], fps: n / d, aspect: video.width / video.height }
}

// One video stream throughout. Splitting a 300 fps take and queuing all its
// later frames while a concat waits for the first range can exhaust memory.
function retime(c) {
  if (c.segments.every((s) => s.speed === 1)) return ''
  let end = c.frames
  let expr
  for (const s of c.segments.toReversed()) {
    end -= s.frames
    const value = `${end * 1000}+(PTS-${s.from * 1000})*${s.frames}/${s.to - s.from}`
    expr = expr ? `if(lt(PTS,${s.to * 1000}),${value},${expr})` : value
  }
  return "settb=1/60000,setpts='" + expr + "',"
}

function gameAudio(filters, c, i, input) {
  const extra=c.audioTailFrames??0
  const prefix = `[${input}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=${(c.sourceFrames + extra) * 800},asetpts=N/SR/TB,highpass=f=75,`
  const finish = `afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, c.frames / 60 - 0.015)}:d=0.015[a${i}]`
  if (c.segments.every((s) => s.speed === 1)) return filters.push(prefix + finish)
  const labels = c.segments.map((_, j) => `[part${i}_${j}]`).join('')
  filters.push(prefix + 'asplit=' + c.segments.length + labels)
  const parts = c.segments.map((s, j) => {
    const output = `[audio${i}_${j}]`
    // Keep the victory call at normal pitch under a slow closing pullback.
    const release = c.cutaway && c.external?.from > 0 && s.from === c.external.from && s.speed < 1
    const post=release && s.to===c.sourceFrames ? Math.min(extra,s.frames-(s.to-s.from)) : 0
    const tempo = post
      ? `afade=t=out:st=${Math.max(0,(s.to-s.from+post)/60-.23)}:d=0.23,`
      : release
      ? `afade=t=out:st=${Math.max(0,(s.to-s.from)/60-.13)}:d=0.13,aecho=0.85:0.88:160|335|570:0.23|0.13|0.06,`
      : s.frames === s.to - s.from
        ? ''
        : `asetrate=${Math.round((48000 * (s.to - s.from)) / s.frames)},aresample=48000,`
    filters.push(
      `[part${i}_${j}]atrim=start_sample=${s.from * 800}:end_sample=${(s.to+post) * 800},asetpts=N/SR/TB,${tempo}apad,atrim=end_sample=${s.frames * 800},asetpts=N/SR/TB${output}`,
    )
    return output
  })
  filters.push(parts.join('') + 'concat=n=' + parts.length + ':v=0:a=1,' + finish)
}

const size =
  'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p'
const clock = 'settb=1/60,setpts=N'

function splice(filters, plan) {
  let video = '[v0]',
    audio = '[a0]'
  for (let i = 1; i < plan.clips.length; i++) {
    const c = plan.clips[i]
    const d = c.dissolve
    const joinV = d
      ? `xfade=transition=fade:duration=${d / 60}:offset=${c.at / 60}`
      : 'concat=n=2:v=1:a=0'
    const joinA = d ? `acrossfade=ns=${d * 800}` : 'concat=n=2:v=0:a=1'
    filters.push(video + `[v${i}]${joinV},fps=60,${clock}[vid${i}]`)
    filters.push(audio + `[a${i}]${joinA},asetpts=N/SR/TB[snd${i}]`)
    video = `[vid${i}]`
    audio = `[snd${i}]`
  }
  if (plan.fragmovie) {
    const accents = [...new Set([plan.dropFrame,...plan.clips.filter(c=>c.line).flatMap(c=>c.impacts),plan.clips.findLast(c=>!c.replay && c.impacts.length)?.impacts.at(-1)])].filter(Number.isInteger)
    const pulse = accents.map(f=>'between(n,'+f+','+(f+1)+')').join('+')
    const fade = Math.min(32,Math.floor(plan.frames/4))
    const titles = plan.titles ? ',ass=film.ass' : ''
    filters.push(video+"eq=contrast=1.072:brightness=-0.022:saturation=0.91,colorbalance=rs=-0.055:gs=0.009:bs=0.045:rh=0.035:bh=-0.048:pl=1,eq=brightness=0.065:contrast=1.08:enable='"+pulse+"'"+titles+
      `,fade=in:s=0:n=10,fade=out:s=${plan.frames-fade}:n=${fade}[grade]`)
    video='[grade]'
  }
  filters.push(video + 'format=yuv420p[video]', audio + 'anull[game]')
}

export function render(dir, source, music, custom) {
  const target = join(dir, 'highlights.mp4')
  if (existsSync(target)) throw Error('Move the previous highlights.mp4 before rendering again.')
  const body = source.fragmovie ? join(dir,'highlights-body.mp4') : target
  if (source.fragmovie && (existsSync(body) || existsSync(join(dir,'cover.jpg'))))
    throw Error('Use a fresh working copy for the movie and cover.')
  if (source.clips.at(-1)?.optionalReverse) {
    const file = join(dir, 'approved-reverse.json')
    source = approveReverse(source, existsSync(file) ? JSON.parse(readFileSync(file,'utf8')).id : null)
  }
  const sources = new Map(source.clips.map((c) => [c.id, inputs(dir, c)]))
  const prepared=source.fragmovie ? finish(dir,source,custom) : {plan:source,edit:custom}
  const plan = conform(prepared.plan, prepared.edit, (item) =>
    inspectShot(sources.get(item.id), item, process.env.CS2_BODY_MODEL),
  )
  for (const review of plan.reviews) {
    console.log(review.id, review.action, review.reason)
    if (review.reason === 'model-failed')
      console.warn('Check CS2_PYTHON and CS2_BODY_MODEL. Keeping the original POV.')
  }
  let alignment
  if (music) {
    if (music.drop !== undefined) alignment = { drop: music.drop, method: 'manual' }
    else {
      try {
        alignment = alignMusic(music.path, plan)
      } catch (e) {
        console.warn(e.message, source.fragmovie ? 'Composing original score.' : 'Rendering with game sound only.')
        alignment = { method: 'game-only', reason: e.message }
        music = undefined
      }
    }
  }
  const endingPath = join(dir,'music-ending.json')
  const cue = existsSync(endingPath) ? JSON.parse(readFileSync(endingPath,'utf8').replace(/^\uFEFF/,'')) : undefined
  if (cue !== undefined && !music) throw Error('A reviewed music ending needs its matching --bgm and alignment.')
  if(!music && source.fragmovie) {
    music=score(dir,plan)
    alignment=music.alignment
  }
  const args = ['-v', 'error', '-nostdin', '-n', '-filter_complex_threads', '4']
  const filters = []
  let index = 0
  for (const [i, c] of plan.clips.entries()) {
    const { paths, fps } = sources.get(c.id)
    const v = index
    for (const path of paths) {
      args.push('-threads', '2', '-i', path)
      index++
    }
    const mix =
      fps >= 295
        ? c.segments.some((s) => s.speed < 1)
          ? 'tmix=frames=2,'
          : "tmix=frames=5:weights='1 2 4 2 1',"
        : ''
    const intro = c.external || c.line ? join(dir,'world',c.id,'take0000','video.mp4') : join(dir, 'angles', c.id + '.mp4')
    const useCamera = !!c.line || !!c.external || (
      !!c.camera &&
      existsSync(intro) &&
      c.segments.every((s) => s.speed === 1 || s.from >= c.camera.frames))
    if (c.orbit && !useCamera) throw Error('Missing or retimed intro')
    const inserts=c.inserts ?? []
    c.cameraUsed = useCamera || inserts.length>0
    const detail = focusFilter(c.focus) + (c.replay ? replayLabel() : '')
    let partner
    const switchFrame = c.marks?.find((m) => m.kind === 'handoff')?.frame
    if (c.handoff && !useCamera && switchFrame != null && existsSync(join(dir, c.id + '_team'))) {
      try {
        partner = inputs(dir, { ...c, id: c.id + '_team', frames: c.sourceFrames })
      } catch (e) {
        console.warn(e.message, 'Using the original POV for the flash assist.')
      }
    }
    if (c.handoff) c.handoffUsed = !!partner
    const outputLabel=inserts.length ? '[uncovered'+i+']' : '[v'+i+']'
    const label = useCamera || partner ? '[base]' : outputLabel
    filters.push(
      `[${v}:v:0]setpts=PTS-STARTPTS,${mix}${retime(c)}fps=60,${size},tpad=stop_mode=clone:stop_duration=0.4,trim=end_frame=${c.frames},${clock}${detail}${label}`,
    )
    gameAudio(filters, c, i, v + paths.length - 1)
    if (partner) {
      // Keep the original thrower's sound bed. Cut pictures at one common
      // source instant without adding a replay or duplicating a gunshot.
      args.push('-threads', '2', '-i', partner.paths[0])
      filters.push(
        `[${index++}:v:0]setpts=PTS-STARTPTS,${retime(c)}fps=60,${size},tpad=stop_mode=clone:stop_duration=0.4,trim=end_frame=${c.frames},${clock}${replayLabel(true)}[mate${i}]`,
      )
      filters.push(
        `[base][mate${i}]overlay=eof_action=pass:repeatlast=0:enable='gte(n,${switchFrame - c.at})',${clock}[v${i}]`,
      )
    }
    if (useCamera) {
      if (alignment?.section || usesPhraseTiming(plan)) c.cameraTrim = cameraTrim(c,alignment)
      const angle = probe(intro).streams.find((s) => s.codec_type === 'video')
      const from=c.line?.from??c.external?.from??0, length=c.line?.frames??c.external?.frames??c.camera.frames
      const factor=c.line?4:c.external?.factor??1
      if (!(Number(angle?.duration) * 60 * factor >= length - 0.01))
        throw Error('Short or invalid camera take: ' + intro)
      args.push('-threads', '2', '-i', intro)
      const crop=c.orbit?'crop=iw*0.86:ih*0.86:0:ih*0.07,':''
      const fx=c.line && tracer(dir,c)
      const cinema=usesPhraseTiming(plan) && c.treatment==='clutch' && !c.line
      const angleSize=cinema ? 'scale=1920:1080:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1920:1080,setsar=1,format=yuv420p' : size
      const lens = cinema ? 'vignette=PI/5,drawbox=y=0:h=76:w=iw:c=black:t=fill,drawbox=y=ih-76:h=76:w=iw:c=black:t=fill,' : plan.fragmovie ? 'vignette=PI/4.3,drawbox=y=0:h=112:w=iw:c=black:t=fill,drawbox=y=ih-112:h=112:w=iw:c=black:t=fill,' : ''
      filters.push(`[${index++}:v:0]setpts=(PTS-STARTPTS)*${factor},fps=60,${crop}${angleSize},trim=end_frame=${length},${lens}${clock}+${from}[angle]`)
      // Gate the overlay only. The video timestamps and game audio stay untouched.
      const gate = (c.cameraTrim?.head || c.cameraTrim?.tail)
        ? ":enable='between(n,"+(c.cameraTrim.inFrame-c.at)+","+(c.cameraTrim.outFrame-c.at-1)+")'" : ''
      filters.push(`[base][angle]overlay=eof_action=pass:repeatlast=0${gate},${clock}`+(fx?'[flight]':outputLabel))
      if(fx){
        args.push('-f','rawvideo','-pixel_format','rgba','-video_size','320x320','-framerate','60','-i',fx.path)
        filters.push(`[${index++}:v]settb=1/60,setpts=N+${fx.at}[trail]`,
          `[flight][trail]overlay=x='${fx.x}':y='${fx.y}':repeatlast=0:eof_action=pass,${clock}[v${i}]`)
        c.line.tracer=true
      }
    }
    let prev=outputLabel
    for (const [j,v] of inserts.entries()) {
      const path=join(dir,'world',v.id,'take0000','video.mp4')
      const take=probe(path).streams.find(s=>s.codec_type==='video')
      if (!(Number(take?.duration)*60>=v.frames-.01)) throw Error('Short insert '+v.id)
      const next=j===inserts.length-1?'[v'+i+']':'[layer'+i+'_'+j+']'
      const pic='[cut'+i+'_'+j+']'
      args.push('-threads','2','-i',path)
      const crop='scale=1920:1080:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1920:1080,setsar=1,format=yuv420p'
      filters.push('['+(index++)+':v:0]setpts=PTS-STARTPTS,fps=60,trim=end_frame='+v.frames+','+crop+
        ',vignette=PI/5,drawbox=y=0:h=76:w=iw:c=black:t=fill,drawbox=y=ih-76:h=76:w=iw:c=black:t=fill,'+clock+'+'+v.from+pic)
      filters.push(prev+pic+"overlay=eof_action=pass:repeatlast=0:enable='between(n,"+v.from+","+(v.from+v.frames-1)+")',"+clock+next)
      prev=next
    }
  }
  plan.titles=existsSync(join(dir,'film.ass'))
  splice(filters, plan)
  let bus = '[game]'
  if (music) {
    const offset = Math.round(alignment.drop * 48000) - plan.dropFrame * 800
    const ending = musicEnding(plan, cue)
    alignment.ending = ending.info
    if (Math.round(Number(probe(music.path).format.duration) * 48000) < plan.frames * 800 + offset)
      throw Error('BGM too short after drop alignment')
    args.push('-i', music.path)
    filters.push(
      '[' +
        index +
        ':a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=start_sample=' +
        Math.max(0, offset) +
        ',asetpts=N/SR/TB,adelay=' +
        Math.max(0, -offset) +
        'S:all=1,' +
        musicEnvelope(plan.clips) +
        ',' + ending.filter + '[bgm]',
      '[game]asplit=2[dry][key]',
      '[bgm][key]sidechaincompress=threshold=0.06:ratio=2.4:attack=8:release=140[duck]',
      '[dry][duck]amix=inputs=2:duration=first:normalize=0[mixed]',
    )
    bus = '[mixed]'
  }
  const subtitles = []
  if (plan.clips.some((c) => c.replay)) {
    const stamp = (frame) =>
      new Date(Math.round((frame * 1000) / 60)).toISOString().slice(11, 23).replace('.', ',')
    const cues = plan.clips
      .filter((c, i) => c.replay || plan.clips[i + 1]?.replay)
      .map((c, i) =>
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
  filters.push(bus + 'aresample=192000,alimiter=limit=0.71:level=0:latency=1,aresample=48000[audio]')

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
      body,
    ],
    { stdio: 'inherit', ...(plan.titles ? {cwd: dir} : {}) },
  )
  let artwork
  if (body !== target) {
    const poster = ['poster.png','poster.jpg'].map(file=>join(dir,file)).find(p=>existsSync(p))
    artwork = cover(body,dir,poster,plan)
    unlinkSync(body)
  }
  const { fps = 60, frames, dropFrame, clips, assessment, applied } = plan
  writeFileSync(
    join(dir, 'timeline.json'),
    JSON.stringify(
      {
        fps,
        frames,
        dropFrame,
        clips,
        assessment: assessment && {
          id: assessment.id,
          action: assessment.action,
          ok: assessment.ok,
          reason: assessment.reason,
        },
        reviews: plan.reviews,
        applied,
        cover: artwork,
        music: alignment ?? { method: 'game-only' },
        ...((plan.fragmovie || usesPhraseTiming(plan)) && { viewCuts:cutReport(plan,alignment) }),
      },
      null,
      2,
    ) + '\n',
  )
  if (plan.reviews.length) writeFileSync(join(dir, 'vision.html'), reviewPage(plan.reviews))
  const info = probe(target)
  const v = info.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = info.streams.find((s) => s.codec_type === 'audio')
  if (
    Number(v.nb_frames) !== plan.frames ||
    v.avg_frame_rate !== '60/1' || v.width!==1920 || v.height!==1080 || a?.codec_name!=='aac' ||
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
    '-map',
    '0:V:0',
    '-vf',
    'fps=1,scale=320:180,tile=5x6',
    '-q:v',
    '3',
    join(dir, 'review-%03d.jpg'),
  ])
  console.log(target, v.nb_frames, 'frames. Check POV, gunshots and review sheets before delivery.')
}
