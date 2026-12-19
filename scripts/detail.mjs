// A centred push on the actual scope image. On the 60 fps output clock,
// reach the tightest framing at the remapped hit, then restore the full HUD.
export function focusFilter(focus) {
  if (!focus) return ''
  const { at, frames, zoom } = focus
  const distance = `min(1,abs(on-${at})*2/${frames})`
  const curve = `1+(${zoom}-1)*(1+cos(PI*${distance}))/2`
  return `,zoompan=z='${curve}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1920x1080:fps=60,setsar=1,settb=1/60,setpts=N`
}

// Mark a replay or team view below the radar, even on FFmpeg builds without
// drawtext/libass and on platforms that strip the separate subtitle track.
export function replayLabel(team = false) {
  const glyphs = team
    ? [
        [31, 4, 4, 4, 4, 4, 4],
        [31, 16, 16, 30, 16, 16, 31],
        [14, 17, 17, 31, 17, 17, 17],
        [17, 27, 21, 21, 17, 17, 17],
        [],
        [30, 17, 17, 30, 16, 16, 16],
        [14, 17, 17, 17, 17, 17, 14],
        [17, 17, 17, 17, 17, 10, 4],
      ]
    : [
        [30, 17, 17, 30, 20, 18, 17],
        [31, 16, 16, 30, 16, 16, 31],
        [30, 17, 17, 30, 16, 16, 16],
        [16, 16, 16, 16, 16, 16, 31],
        [14, 17, 17, 31, 17, 17, 17],
        [17, 17, 10, 4, 4, 4, 4],
      ]
  const boxes = [
    `drawbox=54:364:${team ? 176 : 138}:40:color=0x0b111a@0.90:t=fill`,
    `drawbox=54:364:5:40:color=${team ? '0x45d6c6' : '0xffae42'}:t=fill`,
  ]
  for (const [i, letter] of glyphs.entries()) {
    for (const [row, value] of letter.entries()) {
      for (const part of value.toString(2).padStart(5, '0').matchAll(/1+/g)) {
        boxes.push(
          `drawbox=${69 + i * 19 + part.index * 3}:${374 + row * 3}:${part[0].length * 3}:3:color=white:t=fill`,
        )
      }
    }
  }
  return ',' + boxes.join(',')
}
