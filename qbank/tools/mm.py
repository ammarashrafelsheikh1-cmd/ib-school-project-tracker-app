import re
A=dict(H=1.01,He=4.00,Li=6.94,C=12.01,N=14.01,O=16.00,F=19.00,Na=22.99,Mg=24.31,Al=26.98,Si=28.09,P=30.97,S=32.07,Cl=35.45,K=39.10,Ca=40.08,Cr=52.00,Mn=54.94,Fe=55.85,Co=58.93,Ni=58.69,Cu=63.55,Zn=65.38,Br=79.90,Ag=107.87,I=126.90,Ba=137.33,Au=196.97,Pb=207.2,Sn=118.71,Ti=47.87,V=50.94,Ar=39.95,Sr=87.62,Rb=85.47,Xe=131.29,Kr=83.90,Ne=20.18,B=10.81,Se=78.96,Hg=200.59)
def M(f):
    def parse(s,i=0):
        tot=0
        while i<len(s):
            if s[i]=='(':
                v,i=parse(s,i+1); m=re.match(r'\d+',s[i:]); n=int(m.group()) if m else 1; i+=len(m.group()) if m else 0; tot+=v*n
            elif s[i]==')': return tot,i+1
            else:
                m=re.match(r'([A-Z][a-z]?)(\d*)',s[i:]); tot+=A[m.group(1)]*(int(m.group(2)) if m.group(2) else 1); i+=len(m.group())
        return tot,i
    parts=f.split('.'); t=0
    for p in parts:
        m=re.match(r'(\d+)(.*)',p)
        t+= int(m.group(1))*parse(m.group(2))[0] if m else parse(p)[0]
    return t
L=6.02e23
