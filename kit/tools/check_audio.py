"""Gate the soundtrack. Exit 1 on: loudness outside -15..-13 LUFS, true peak above -1 dBTP, music placed from
more than one source segment (spliced), music shorter than the last VO end + 3 s, or more than 0.6 s of
near-silence (< -45 dBFS) in the first 1.5 s.
usage (cwd = the film folder): python <kit>/tools/check_audio.py [mix.wav] [placement.json]
"""
import json, os, re, subprocess, sys
import numpy as np
import soundfile as sf
from film import ROOT


def loudness(path):
    log = subprocess.run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    summ = log[log.rfind('Summary:'):]
    lufs = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summ).group(1))
    tp = float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', summ).group(1))
    return lufs, tp


def check(mix, placement):
    errors = []
    lufs, tp = loudness(mix)
    if not -15 <= lufs <= -13: errors.append(f'loudness {lufs} LUFS outside -15..-13')
    if tp > -1: errors.append(f'true peak {tp} dBTP above -1')
    p = json.load(open(placement))
    segs = p['music_segments']
    if len(segs) != 1: errors.append(f'music spliced: {len(segs)} source segments')
    if sum(s['length'] for s in segs) < p['vo_end'] + 3: errors.append(f'music {sum(s["length"] for s in segs):.1f}s shorter than VO end {p["vo_end"]:.1f}s + 3')
    x, sr = sf.read(mix, dtype='float32', always_2d=True)
    head = x[: int(1.5 * sr)].mean(axis=1)
    n = int(0.01 * sr)
    quiet = sum(1 for i in range(0, len(head) - n, n) if 20 * np.log10(np.sqrt(np.mean(head[i:i + n] ** 2)) + 1e-9) < -45) * 0.01
    if quiet > 0.6: errors.append(f'{quiet:.2f}s of near-silence in the first 1.5s (pickup intro?)')
    return errors, {'lufs': lufs, 'true_peak': tp, 'segments': len(segs), 'quiet_head_s': round(quiet, 2)}


if __name__ == '__main__':
    mix = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'audio', 'mix.wav')
    placement = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'build', 'music', 'placement.json')
    errors, info = check(mix, placement)
    print(json.dumps(info))
    for e in errors: print('✖', e)
    print('audio ok' if not errors else f'{len(errors)} problem(s)')
    sys.exit(1 if errors else 0)
