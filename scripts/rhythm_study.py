"""Offline reference analysis. Requires Python 3.10+, NumPy and FFmpeg.
No authentication or network. Analysis output contains numbers, not original tracks.
"""
from pathlib import Path
import argparse
import json
import re
import subprocess
import numpy as np


def onset(pcm):
    """5 ms hop, 48 ms window. Keep low-end and full-mix novelty separate."""
    x = np.asarray(pcm, dtype=np.float32) / 32768
    win = np.lib.stride_tricks.sliding_window_view(np.pad(x, 192), 384)[::40]
    mags = np.abs(np.fft.rfft(win * np.hanning(384), axis=1))
    bands = []
    for sub in (mags[:, 2:8], mags[:, 8:95]):
        z = np.log1p(3 * sub)
        diff = np.maximum(0, z[3:] - z[:-3]).mean(axis=1)
        # Centre the 15 ms difference and compensate for the analysis window.
        env = np.pad(diff, (2, 1))
        env = np.minimum(2., env / max(1e-6, np.quantile(env, .94)))
        bands.append(np.convolve(env, [1, 2, 3, 2, 1], 'same') / 9)
    return .68 * bands[0] + .32 * bands[1]


def pulse(signal, time):
    """Audio-only local estimate. Independent of cuts. Game sounds can still influence the estimate."""
    i = int(round(time * 200))
    left = max(0, i - 1200)
    x = signal[left:i + 1200].copy()
    if len(x) < 1000 or x.max() < .01:
        return None
    x -= np.mean(x)
    # Mask 360 ms around the integer-second anchor, not around picture cuts.
    x[max(0, i-left-36):i-left+36] = 0
    ac = np.correlate(x, x, mode='full')[len(x)-1:]
    ac = ac / max(1e-8, ac[0])
    periods = np.arange(66, 151, .25)
    quality = sum(weight * np.interp(k * periods, np.arange(len(ac)), ac)
                  for k, weight in ((1, .45), (2, .3), (3, .15), (4, .1)))
    k = int(quality.argmax())
    step = periods[k]
    # Look for many onsets on one grid. Clarity measures prominence, not uniqueness.
    times = np.arange(len(x))
    phases = np.arange(round(step))
    phase_bins = np.rint(times % step).astype(int) % len(phases)
    weights = np.bincount(phase_bins, weights=x, minlength=len(phases))
    smooth = np.exp(-.5 * (np.minimum(phases, len(phases)-phases) / 3.)**2)
    corr = np.fft.ifft(np.fft.fft(weights) * np.fft.fft(smooth)).real
    phase = int(corr.argmax())
    offset = ((i-left-phase + step/2) % step - step/2)
    floor = np.std(corr)
    clarity = (corr[phase] - corr.mean()) / max(floor, 1e-7)
    return dict(periodMs=float(step*5), offsetMs=round(float(offset*5), 2),
                periodicity=round(float(quality[k]), 3), clarity=round(float(clarity), 2),
                stable=bool(quality[k] >= .17 and clarity >= 1.55))


def cuts(rgb):
    """Only sharp discontinuities. Exclude probable one-frame flashes and continuous pans."""
    # Use small batches to keep memory bounded even on longer clips.
    n = len(rgb)
    d = np.zeros(n)
    for i in range(1, n, 160):
        dif = np.diff(rgb[i-1:i+160].astype(np.int16), axis=0)
        d[i:i+160] = np.abs(dif).mean(axis=(1, 2, 3))
    for i in range(4, n-4):
        if d[i] < 20 or d[i] != max(d[i-3:i+4]):
            continue
        base = np.median([*d[i-3:i], *d[i+1:i+4]])
        if d[i] < 2.4 * max(3., base):
            continue
        sustained = np.abs(rgb[i-2].astype(np.int16) - rgb[i+2]).mean()
        if sustained < .64 * d[i]:
            continue
        yield i


def measure(rgb, pcm):
    if len(rgb) < 150 or abs(len(rgb)/30 - len(pcm)/8000) > .2:
        raise ValueError('Need at least 5 s with aligned audio and video')
    env = onset(pcm)
    # Estimate phase at fixed one-second intervals, independently of picture content.
    grids = [pulse(env, i) for i in range(int(len(rgb)/30)+1)]
    rows = []
    for f in cuts(rgb):
        t = f / 30
        sec = min(len(grids)-1, round(t))
        g = grids[sec]
        if not g:
            rows.append(dict(frame=f, stable=False))
            continue
        period = g['periodMs']
        ms = ((t-sec)*1000 + g['offsetMs'] + period/2) % period - period/2
        rows.append(dict(**{**g, 'offsetMs':round(ms, 2)}, frame=f))
    return dict(frames=len(rgb), grid=grids, cuts=rows)


def report(results):
    """Control for the duration of each pulse. Shift entire videos, not individual edits."""
    stable = [(idx, c) for idx, row in enumerate(results) for c in row['cuts'] if c['stable']]
    summary = dict(videos=len(results), frames=sum(row['frames'] for row in results),
                   candidates=sum(len(row['cuts']) for row in results), stable=len(stable))
    if not stable:
        return summary
    video = np.array([idx for idx, _ in stable])
    ms = np.array([c['offsetMs'] for _, c in stable])
    period = np.array([c['periodMs'] for _, c in stable])
    rng = np.random.default_rng(518)
    sims = []
    for _ in range(2000):
        shift = rng.uniform(-.5, .5, len(results))
        shifted = ((ms / period + shift[video] + .5) % 1 - .5) * period
        sims.append(np.mean(abs(shifted) <= 50))
    summary.update(within50ms=int(np.count_nonzero(abs(ms) <= 50)),
                   observedPct=round(float(np.mean(abs(ms) <= 50) * 100), 2),
                   shiftedPct=np.round(np.percentile(sims, [2.5, 50, 97.5]) * 100, 2).tolist(),
                   periodMs=np.percentile(period, [25, 50, 75]).tolist())
    return summary


def spectrum(pcm):
    """80 ms windows on a 20 ms hop. Compare mixed soundtracks, not song identities."""
    windows = np.lib.stride_tricks.sliding_window_view(pcm / 32768., 640)[::160]
    f = np.abs(np.fft.rfft(windows * np.hanning(640), axis=1))[:, 2:242]
    z = np.log1p(f.reshape(len(f), 60, 4).mean(2) * 4)
    z -= z.mean(axis=1, keepdims=True)
    z -= z.mean(axis=0)
    return (z / np.maximum(1e-6, np.linalg.norm(z, axis=1, keepdims=True))).astype(np.float32)


def compare(a, b):
    # For already aligned openings only. A positive offset means seek later in b.
    end = min(2600, len(a), len(b) - 10)
    if end < 200:
        return None
    def similarity(shift):
        start = max(0, -shift)
        return float((a[start:end] * b[start+shift:end+shift]).sum(axis=1).mean())
    value, shift = max((similarity(s), s) for s in range(-10, 11))
    return dict(similarity=round(value, 4), offsetMs=shift * 20, endSeconds=end / 50)


def study(file, include_spectrum=False):
    def ff(*args):
        return subprocess.check_output(['ffmpeg', '-nostdin', '-v', 'error',
            '-protocol_whitelist', 'file,pipe', '-i', str(file.resolve()), *args])
    rgb = np.frombuffer(ff('-an','-vf','fps=30,scale=128:72:flags=area',
                           '-pix_fmt','rgb24','-f','rawvideo','-'), 'u1')
    pcm = np.frombuffer(ff('-vn','-ar','8000','-ac','1','-f','s16le','-'), '<i2')
    return measure(rgb.reshape(-1,72,128,3), pcm), spectrum(pcm) if include_spectrum else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('index', type=Path, help='index.json from creator-study.mjs')
    parser.add_argument('folder', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--compare', metavar='BV', help='compare aligned openings to a BV in this index')
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new output path')
    index = json.loads(args.index.read_text(encoding='utf-8-sig'))
    rows = index if isinstance(index, list) else index['rows']
    if not rows or len({row['id'] for row in rows}) != len(rows):
        parser.error('Expected nonempty index with one row per BV')
    output = []
    tracks = {}
    if args.compare and not any(row['id'] == args.compare for row in rows):
        parser.error('Comparison BV missing from index')
    for row in rows:
        key = row['id']
        if not re.fullmatch(r'BV[a-zA-Z0-9]{10}',key) or not 5 <= row['duration'] <= 300:
            raise ValueError('Expected a BV identifier and 5–300 s reference')
        file = next((args.folder/(key+'.'+ext) for ext in ('mp4','mkv','webm')
                     if (args.folder/(key+'.'+ext)).is_file()), None)
        if not file:
            raise FileNotFoundError(key)
        result, track = study(file, bool(args.compare))
        if args.compare:
            tracks[key] = track
        output.append(dict(id=key, **result))
        print(key, len(result['cuts']), 'candidates')
    if args.compare:
        for item in output:
            item['comparison'] = compare(tracks[args.compare], tracks[item['id']])
    summary = report(output)
    print(json.dumps(summary, ensure_ascii=False))
    with args.output.open('x',encoding='utf-8') as f:
        json.dump(dict(summary=summary, reference=args.compare, rows=output), f, ensure_ascii=False, indent=2)


if __name__ == '__main__':
    main()
