# Rebalance MC answer letters by swapping options, only where safe.
import re,sys,random
def blocks_of(txt):
    parts=re.split(r'(?m)^(?=@)',txt); return parts
num=re.compile(r'^\s*[−\-]?\$?[−\-]?\d')
VERBS=set('is are was were and or would could gives give states says describes suggests shows also only wrongly confuses has have lists names uses misses ignores reverses mixes treats refers fails contains includes might may'.split())
def letter_ref(s):
    for m in re.finditer(r'(?<![\w/{+\-])([A-D])(?![\w}])',s):
        if m.group(1)=='A':
            w=re.match(r'\s+([a-z]+)',s[m.end():])
            if w and w.group(1) not in VERBS: continue   # article "A play", "A memoir"
        return True
    return False
for path in sys.argv[1:]:
    txt=open(path,encoding='utf8').read(); parts=blocks_of(txt)
    rnd=random.Random(path)
    mcs=[]
    for i,p in enumerate(parts):
        if not p.startswith('@mc'): continue
        lines=p.split('\n'); opt={}; ans=None
        for j,l in enumerate(lines):
            m=re.match(r'^([A-D])[.)]\s+(.*)$',l)
            if m: opt[m.group(1)]=j
            if l.startswith('= '): ans=j
        if len(opt)!=4 or ans is None: continue
        key=lines[ans][2]; expl=lines[ans][3:]
        plain=re.sub(r'\$[^$]*\$|\{\{.*?\}\}','',expl)
        plain=re.sub(r"\bA (Doll's House|Family Supper)\b|\bA (Level|level)s?\b",'',plain)
        plain=re.sub(r'\b(Criteri(on|a)|Text|Paper|Section)\s+[A-D](\s*(,|and|-|–|or)\s*[A-D])*\b','',plain)
        texts=[lines[opt[k]][3:] for k in 'ABCD']
        safe=not letter_ref(plain) and not re.search(r'\b(first|second|third|fourth|last|final|former|latter)\s+(option|statement|answer|choice|one|two|three)\b|\b(former|latter)\b',plain,re.I) and not all(num.match(t) for t in texts) \
             and not any(re.search(r'\b(I{1,3}|IV|[A-D])\s+only\b|\bonly\s+(I{1,3}|IV|[A-D])\b|^I,|^I and|^II',t) for t in texts) and not any(re.search(r'\b(all|none|neither) of (the )?(above|these|them)\b|\bboth (of )?(the )?(above|options|statements|answers)\b',t,re.I) or re.search(r'^(Both|Neither|both|neither)\s+([A-D]|I{1,3}|IV)\b',t) for t in texts)
        mcs.append([i,lines,opt,ans,key,safe])
    want=len(mcs)/4
    cnt={k:sum(1 for m in mcs if m[4]==k) for k in 'ABCD'}
    order=[m for m in mcs if m[5]]; rnd.shuffle(order)
    for m in order:
        i,lines,opt,ans,key,_=m
        if cnt[key]<=want: continue
        tgt=min('ABCD',key=lambda k:cnt[k])
        if cnt[tgt]>=want: continue
        a,b=opt[key],opt[tgt]
        ta,tb=lines[a][3:],lines[b][3:]
        lines[a]=key+'. '+tb; lines[b]=tgt+'. '+ta
        lines[ans]='= '+tgt+lines[ans][3:]
        cnt[key]-=1; cnt[tgt]+=1; m[4]=tgt
        parts[i]='\n'.join(lines)
    open(path,'w',encoding='utf8').write(''.join(parts))
    print(path.split('/')[-1],cnt)
