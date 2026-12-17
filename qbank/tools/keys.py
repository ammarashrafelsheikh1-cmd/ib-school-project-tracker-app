import re,sys
t=open(sys.argv[1]).read()
for b in re.split(r'(?m)^@mc\s*\n',t)[1:]:
    b=b.split('\n@')[0]
    lines=b.strip().split("\n")
    opts={l[0]:l[3:] for l in lines if re.match(r'^[A-D]\. ',l)}
    ans=[l for l in lines if l.startswith("= ")][0][2]
    print(ans,"|",lines[0][:50],"|",opts[ans][:70])
