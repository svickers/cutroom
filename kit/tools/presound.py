"""Objective start check for VO takes: a separate sound before the first word (an "eh", a click, a breath)
shows up as a short burst followed by a gap (>= 40 ms under -42 dBFS) within the first 0.6 s.
usage: python tools/presound.py <wav>...   prints one JSON row per file; exit 1 if any has a pre-sound."""
import json, subprocess, sys
import numpy as np

def frames(path, sr=16000):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32); n = sr // 100
    return 20 * np.log10(np.sqrt(np.mean(x[: len(x) // n * n].reshape(-1, n) ** 2, axis=1)) + 1e-9)

def check(path):
    db = frames(path)[:60]                     # first 0.6 s in 10 ms frames
    loud = db > -42
    if not loud.any(): return {'file': path, 'presound': False, 'note': 'quiet head'}
    i = int(np.argmax(loud))                   # first sound
    j = i
    while j < len(db) and loud[j]: j += 1      # end of first burst
    k = j
    while k < len(db) and not loud[k]: k += 1  # end of the gap after it
    gap, burst = (k - j) * 10, (j - i) * 10
    pre = k < len(db) and gap >= 40 and burst <= 80   # short blip then a gap: a click or breath, not a word
    return {'file': path.split('/')[-1], 'presound': bool(pre), 'burst_ms': burst, 'gap_ms': gap}

rows = [check(p) for p in sys.argv[1:]]
for r in rows: print(json.dumps(r))
sys.exit(1 if any(r['presound'] for r in rows) else 0)
