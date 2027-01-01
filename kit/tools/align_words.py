"""Times the script's own words from a speech-to-text transcript, and finds words a take says that the script does not.

Whisper splits words ("2" + ",000", "store front"), joins them ("CheckList") and writes numbers its own way, so words are
matched by what they spell, never by their count. It also often starts a sentence's first word in the pause before it;
that word is moved to where the voice starts again. build_audio.py imports `align` and `speech`.

Run as a script it prints one JSON row for each transcript word that is not in the script (`cutroom check` reads them):
{"id", "k": script word it is at, "heard", "script": what the script has there, or ""}. Free: it reads build/vo/words/.
usage (cwd = the film folder): cutroom kit align_words.py [lineId...]
"""
import json, os, re, sys, unicodedata
from difflib import SequenceMatcher
import numpy as np
from film import film, load_script

NUM = {w: str(n) for n, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen '
                                       'fifteen sixteen seventeen eighteen nineteen'.split())}
NUM.update({w: str(n * 10) for n, w in enumerate('twenty thirty forty fifty sixty seventy eighty ninety'.split(), 2)}, oh='0')
ZEROS = {'hundred': 2, 'thousand': 3}
SYMBOL = {'%': 'percent', '°': 'degrees', '&': 'and', '+': 'plus'}
CLOSES = re.compile(r'[.,?!:;…—–]["\'”’)\]]*$')   # a word that ends a clause


def spelled(ws):
    """What each word spells, in letters and digits only: "forty-five" "hundred" -> "45" "00", "35%" -> "35percent"."""
    parts = []   # [word index, text, does a number go on into the next part?]
    for k, w in enumerate(ws):
        for sym, name in SYMBOL.items(): w = w.replace(sym, name)
        bits = re.split(r'[-–—]', unicodedata.normalize('NFKD', w.lower()))
        parts += [[k, re.sub(r'[\W_]', '', b), n < len(bits) - 1 or not CLOSES.search(w)] for n, b in enumerate(bits)]
    out, tail = [''] * len(ws), ''   # tail: the digits of the number words just after this one
    for n in range(len(parts) - 1, -1, -1):
        k, p, goes_on = parts[n]
        after = parts[n + 1][1] if n + 1 < len(parts) and goes_on else ''
        if not goes_on: tail = ''
        if p in NUM:
            p = NUM[p]
            if len(p) == 2 and p[0] > '1' and p[1] == '0' and NUM.get(after, '0') in '123456789': p = p[0]   # twenty-five: 2, 5
            tail = p + tail
        elif p in ZEROS:
            p = '0' * (ZEROS[p] - len(tail) if len(tail) <= ZEROS[p] else ZEROS[p])
            tail = p + tail
        elif p == 'a' and after in ZEROS: p, tail = '1', ''
        elif p == 'and' and tail and n and parts[n - 1][1] in ZEROS and parts[n - 1][2]: p = ''   # a hundred and ninety
        else: tail = ''
        out[k] = p + out[k]
    return out


def match(script_ws, heard_ws):
    """Pairs (script word, transcript word, letters in common), in order: whole words first, then letters in between."""
    A, B = spelled(script_ws), spelled(heard_ws)
    ia, ib = [k for k, w in enumerate(A) if w], [j for j, w in enumerate(B) if w]
    pairs = {}
    for tag, a0, a1, b0, b1 in SequenceMatcher(None, [A[k] for k in ia], [B[j] for j in ib], autojunk=False).get_opcodes():
        own = [k for k in ia[a0:a1] for _ in A[k]]
        bown = [j for j in ib[b0:b1] for _ in B[j]]
        text, heard = ''.join(A[k] for k in ia[a0:a1]), ''.join(B[j] for j in ib[b0:b1])
        for a, b, n in SequenceMatcher(None, text, heard, autojunk=False).get_matching_blocks():
            for d in range(n):
                p = (own[a + d], bown[b + d]); pairs[p] = pairs.get(p, 0) + 1
    return [(k, j, n) for (k, j), n in sorted(pairs.items())], A, B


def speech(x, sr, gap=0.13, level=-42):
    """Where the voice is on in a take (mono samples, -1..1): [(start, end)] in seconds. Stops under `gap` are part of a word."""
    h = sr // 100; n = len(x) // h
    loud = 20 * np.log10(np.sqrt((np.asarray(x[:n * h], dtype=float).reshape(n, h) ** 2).mean(1)) + 1e-6) > level
    seg = []
    for i in np.where(loud)[0].tolist():
        if seg and i - seg[-1][1] <= gap * 100: seg[-1][1] = i + 1
        else: seg.append([i, i + 1])
    return [(a / 100, b / 100) for a, b in seg if b - a >= 6]


def align(text, words, voice, dur):
    """[(start, end)] in take seconds, one for each word of `text`. words: Whisper's [{word, start, end}]; voice: speech()."""
    if not words: raise ValueError('the transcript has no word times')
    sc, m = text.split(), len(words)
    s, e, hit = [None] * len(sc), [None] * len(sc), {}
    for k, j, _ in match(sc, [w['word'] for w in words])[0]: hit.setdefault(k, []).append(j)
    for k, js in hit.items(): s[k], e[k] = words[js[0]]['start'], words[js[-1]]['end']
    # Words it heard as something else take the times of the transcript words left over there, else the gap between neighbours.
    k = 0
    while k < len(sc):
        if k in hit: k += 1; continue
        end = next((q for q in range(k, len(sc)) if q in hit), len(sc)); n = end - k
        left = words[hit[k - 1][-1] + 1 if k else 0: hit[end][0] if end < len(sc) else m]
        for q in range(n):
            if left:
                a, b = q * len(left) // n, max(q * len(left) // n, (q + 1) * len(left) // n - 1)
                s[k + q], e[k + q] = left[a]['start'], left[b]['end']
            else:
                s[k + q] = e[k - 1] if k else 0.0
                e[k + q] = s[end] if end < len(sc) else dur
        k = end
    starts = [a for a, _ in voice]
    for k, w in enumerate(sc):
        new = s[k]
        if not any(a - 0.02 <= s[k] < b for a, b in voice):                        # it starts in a pause
            new = next((a for a in starts if a >= s[k] - 0.02), s[k])
        elif k and CLOSES.search(sc[k - 1]) and all(abs(s[k] - a) > 0.05 for a in starts):
            # A clause that starts on the tail of the one before, with the pause after that: it starts after the pause.
            # When the word also ends a clause, that voice may be the next word's, so it has to leave this word room.
            limit = e[k] + 0.25
            if k + 1 < len(sc) and CLOSES.search(w): limit = min(limit, s[k + 1] - 0.15)
            new = next((a for a in starts if s[k] < a <= limit), s[k])
        s[k] = max(new, s[k - 1] + 0.02 if k else 0)
    for k in range(len(sc)):
        stop = min(e[k], s[k + 1]) if k + 1 < len(sc) else e[k]
        e[k] = min(dur, max(s[k] + 0.05, stop))
    return list(zip(s, e))


def unscripted(text, heard, say=None):
    """Rows {k, heard, script} for each place where the transcript has a word that `text` (and `say`, the respelling the
    voice was given) does not. Another spelling of the same words ("store front", "2 ,000", "35%") is not one."""
    rows = _odd(text, heard)
    if rows and say:
        also = {j for r in _odd(say, heard) for j in r['js']}
        rows = [r for r in rows if also & set(r['js'])]
    return [{q: r[q] for q in ('k', 'heard', 'script')} for r in rows]


def _odd(text, heard):
    sc, hw = text.split(), heard.split()
    pairs, A, B = match(sc, hw)
    # words that share letters stand or fall together: "store" + "front" with "storefront"
    groups = []
    for k, j, n in pairs:
        if groups and (k in groups[-1]['ks'] or j in groups[-1]['js']): g = groups[-1]
        else: g = {'ks': [], 'js': [], 'n': 0}; groups.append(g)
        if k not in g['ks']: g['ks'].append(k)
        if j not in g['js']: g['js'].append(j)
        g['n'] += n
    used_k, used_j = {k for k, _, _ in pairs}, {j for _, j, _ in pairs}
    money = not re.search(r'\$|dollar', text, re.I)
    bad = [g for g in groups if sum(len(A[k]) for k in g['ks']) != g['n'] or sum(len(B[j]) for j in g['js']) != g['n']
           or (money and any('$' in hw[j] for j in g['js']))]
    # transcript words that match nothing, with the script words (if any) left over at the same place
    j = 0
    while j < len(hw):
        if j in used_j or not B[j]: j += 1; continue
        end = j
        while end < len(hw) and end not in used_j: end += 1
        before = max((k for k, q, _ in pairs if q < j), default=-1)
        after = min((k for k, q, _ in pairs if q >= end), default=len(sc))
        bad.append({'ks': [k for k in range(before + 1, after) if A[k] and k not in used_k], 'at': max(0, before),
                    'js': [q for q in range(j, end) if B[q]]})
        j = end
    say = lambda ws, at: ' '.join(ws[q] for q in at).strip('.,?!:;…"“”')
    return [{'js': g['js'], 'k': g['ks'][0] if g['ks'] else g['at'], 'heard': say(hw, g['js']), 'script': say(sc, g['ks'])}
            for g in sorted(bad, key=lambda g: g['js'][0])]


if __name__ == '__main__':
    for line in load_script()['lines']:
        f = film('build', 'vo', 'words', f"{line['id']}.json")
        if (sys.argv[1:] and line['id'] not in sys.argv[1:]) or not os.path.exists(f): continue
        got = json.load(open(f))
        heard = got.get('text') or ' '.join(w['word'].strip() for w in got.get('words', []))
        for row in unscripted(line['text'], heard, line.get('say')): print(json.dumps({'id': line['id'], **row}, ensure_ascii=False))
