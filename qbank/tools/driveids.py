import re,sys,os
pat=re.compile(r'(?<![A-Za-z0-9_+/=.-])(1[A-Za-z0-9_-]{24,43})(?![A-Za-z0-9_+/=-])')
apply='--apply' in sys.argv
tot=0
for root,dirs,files in os.walk('.'):
    if '.git' in root.split(os.sep): continue
    for f in files:
        p=os.path.join(root,f)
        try: s=open(p,encoding='utf-8').read()
        except Exception: continue
        ids=[m for m in pat.findall(s) if re.search(r'[A-Za-z]',m) and re.search(r'\d',m[1:])]
        if ids:
            tot+=len(ids); print(len(ids),p, ids[:2] if not apply else '')
            if apply:
                s=pat.sub(lambda m: 'DRIVE_ID_REMOVED' if (re.search(r'[A-Za-z]',m.group(1)) and re.search(r'\d',m.group(1)[1:])) else m.group(1), s)
                open(p,'w',encoding='utf-8').write(s)
print('total',tot)
