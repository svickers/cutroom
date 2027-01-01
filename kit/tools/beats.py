"""Beat-track a music take: tempo, beat times, and a coarse loudness curve (for snapping cues)."""
import sys, json, numpy as np, librosa
f = sys.argv[1]
y, sr = librosa.load(f, sr=22050, mono=True)
tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units='time')
rms = librosa.feature.rms(y=y, hop_length=sr // 2)[0]
db = 20 * np.log10(rms + 1e-9)
out = {'file': f, 'tempo': float(np.atleast_1d(tempo)[0]), 'beats': [round(float(b), 3) for b in beats], 'dur': len(y) / sr}
json.dump(out, open(f.rsplit('.', 1)[0] + '_beats.json', 'w'))
print(f, 'tempo', round(out['tempo'], 2), 'beats', len(beats), 'first', out['beats'][:6])
print('loudness/0.5s:', ' '.join(f'{v:.0f}' for v in db))
