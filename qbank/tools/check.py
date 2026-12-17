# Quality report for question-bank source files.
# Usage: python3 check.py <file.txt> [...]
# Prints: answer-key distribution, how often the correct option is the longest (length bias),
# MCs whose correct option is much longer than every distractor, and explanations that mention option letters.
import re, sys
def mcs(txt):
    for b in re.split(r'(?m)^@', txt)[1:]:
        if not b.startswith('mc'): continue
        lines = b.split('\n')[1:]
        opts, ans, stem = {}, None, []
        for l in lines:
            m = re.match(r'^([A-D])[.)]\s+(.*)$', l)
            if m: opts[m.group(1)] = m.group(2)
            elif l.startswith('= '): ans = l[2:]
            elif not opts: stem.append(l)
        if len(opts) == 4 and ans: yield ' '.join(stem).strip(), opts, ans
for f in sys.argv[1:]:
    t = open(f, encoding='utf8').read()
    items = list(mcs(t)); keys = {k: 0 for k in 'ABCD'}; longest = 0; flags = []
    for stem, opts, ans in items:
        k = ans[0]; keys[k] = keys.get(k, 0) + 1
        L = {x: len(v) for x, v in opts.items()}
        others = [L[x] for x in 'ABCD' if x != k]
        if L[k] > max(others): longest += 1
        if L[k] > 1.5 * max(others) and L[k] - max(others) > 25: flags.append('LONG KEY: ' + stem[:70])
        expl = ans[1:]
        if re.search(r'\b(option|answer|choice)\s+[A-D]\b|\(([A-D])\)|\b[B-D]\s+(is|are|was|would|gives)\b', expl): flags.append('LETTER REF: ' + stem[:70])
    n = len(items) or 1
    print(f"{f.split('/')[-1]}: {len(items)} MC, keys {keys}, key is longest option in {longest}/{len(items)} ({100*longest//n}%)")
    for x in flags: print('   ', x)
