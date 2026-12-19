import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const width = 320,
  height = 180,
  rate = 24,
  center = 6
const area = width * height
const stride = area * 12 // RGB24 at twice each analysis dimension
const adapter = fileURLToPath(new URL('./people.py', import.meta.url))

export function detectBodies(rgb, model) {
  const output = execFileSync(
    process.env.CS2_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    [adapter, model],
    { input: rgb, timeout: 60000, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  const result = JSON.parse(output)
  if (!Array.isArray(result) || result.length * stride !== rgb.length)
    throw Error('Body detection frame count mismatch')
  return result
}

function gray(data) {
  const frame = new Uint8Array(area)
  for (let i = 0; i < area; i++) {
    const p = (i + Math.floor(i / width) * width) * 6
    let luma = 0
    for (const j of [p, p + 3, p + 1920, p + 1923])
      luma += data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29
    frame[i] = (luma + 512) >> 10
  }
  return frame
}

function nativeRate(path) {
  const data = JSON.parse(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=avg_frame_rate,r_frame_rate',
        '-of',
        'json',
        path,
      ],
      { timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  )
  const [avg, nominal] = ['avg_frame_rate', 'r_frame_rate'].map((key) => {
    const [a, b] = data.streams[0][key].split('/').map(Number)
    return a / b
  })
  return Math.abs(avg - nominal) < 0.01 ? avg : 0
}

// Time is local to the unretimed capture, before dissolves and music alignment.
export function readWindow(path, seconds, model) {
  const start = seconds - center / rate
  if (!Number.isFinite(start) || start < 0) return { error: 'short-window' }
  const count = 2 * center + 1
  let fps
  try {
    fps = nativeRate(path)
  } catch {
    return { error: 'decode-failed' }
  }
  if (!Number.isFinite(fps) || fps < rate || fps > 1000) return { error: 'unsupported-rate' }
  // Seek just before the first requested native frame. Use explicit frame
  // indices instead of the fps filter's duplicated or rounded estimates.
  const indices = Array.from({ length: count }, (_, i) =>
    Math.round((seconds + (i - center) / rate) * fps),
  )
  const seek = Math.max(0, (indices[0] - 0.25) / fps)
  const select = "select='" + indices.map((n) => 'eq(n,' + (n - indices[0]) + ')').join('+') + "',"
  const times = indices.map((n) => n / fps - seconds)
  const bytes = model ? stride : area
  const filter = model ? 'scale=640:360:flags=area,format=rgb24' : 'scale=320:180:flags=area,format=gray'
  function decode(vf) {
    return execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-xerror',
        '-threads',
        '2',
        '-ss',
        String(seek),
        '-protocol_whitelist',
        'file',
        '-i',
        path,
        '-map',
        '0:v:0',
        '-vf',
        select + vf,
        '-fps_mode',
        'passthrough',
        '-frames:v',
        String(count),
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { timeout: 20000, maxBuffer: count * bytes + 4096, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  }
  let data, crop
  try {
    data = decode(filter)
    // Re-read from the original pixels, never enlarge a downsampled view.
    if (model) crop = decode('crop=iw/2:ih/2,' + filter)
  } catch {
    return { error: 'decode-failed' }
  }
  if (data.length !== count * bytes || (crop && crop.length !== data.length))
    return { error: 'short-window' }
  const frames = Array.from({ length: count }, (_, i) => {
    const raw = data.subarray(i * bytes, (i + 1) * bytes)
    return model ? gray(raw) : raw
  })
  if (!model) return { frames, times, fps }
  try {
    const all = detectBodies(Buffer.concat([data, crop]), model)
    return {
      frames,
      times,
      fps,
      boxes: all.slice(0, count).map((row, i) => mergeViews(row, all[i + count])),
    }
  } catch {
    return { error: 'model-failed' }
  }
}

// Discard clipped people before mapping the second view to full-frame coordinates.
export function mergeViews(full, crop) {
  const inner = crop.filter(
    (b) =>
      b.x - b.w / 2 > 0.015 && b.x + b.w / 2 < 0.985 && b.y - b.h / 2 > 0.015 && b.y + b.h / 2 < 0.985,
  )
  return full.concat(
    inner.map((b) => ({ ...b, x: b.x * 0.5 + 0.25, y: b.y * 0.5 + 0.25, w: b.w * 0.5, h: b.h * 0.5 })),
  )
}
