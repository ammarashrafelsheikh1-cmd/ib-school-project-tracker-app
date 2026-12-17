#!/bin/bash
# lint all agent work dirs, list new/changed files vs stage
cd /home/user/qbank
declare -A S=([m]=math [p]=phys [b]=bus [a]=ara)
declare -A T=([t1]=math [t2]=bus [t3]=ara [t4]=eng)
: > /tmp/claude-0/s/249244280653/scratchpad/changed.txt
for d in work/[mpbat][0-9]; do
  [ -d "$d" ] || continue
  id=$(basename $d); subj=${S[${id:0:1}]}; [ "${id:0:1}" = t ] && subj=${T[$id]}; fl=""; [ $subj = ara ] && fl="--rtl"
  out=$(node tools/build.js $d work/$id-out $fl --no-pdf 2>&1 | grep -i -E 'error|warn' | grep -v -E '^\s*0 ' | head -5)
  [ -n "$out" ] && echo "LINT $id: $out"
  for f in $d/*.txt; do
    b=$(basename "$f")
    sd=stage/$subj; [ $subj = eng ] && sd=eng
    if [ ! -f "$sd/$b" ]; then echo "NEW $subj|$b" >> /tmp/claude-0/s/249244280653/scratchpad/changed.txt
    elif ! cmp -s "$f" "$sd/$b"; then echo "MOD $subj|$b" >> /tmp/claude-0/s/249244280653/scratchpad/changed.txt; fi
  done
done
cat /tmp/claude-0/s/249244280653/scratchpad/changed.txt
# Note: for eng, stage = /home/user/qbank/eng (copy new t4 files there), PDFs build into out/eng.
