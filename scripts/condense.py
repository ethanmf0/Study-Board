# Print a de-duplicated slice of extracted slide text. Usage: python3 -I scripts/condense.py FILE START END
import re, sys
t = open(sys.argv[1]).read()
seen, out = set(), []
for line in t.splitlines():
    l = re.sub(r"\s+", " ", line).strip()
    if len(l) < 3 or l in seen or l.startswith("UCL Institute") or re.fullmatch(r"[\d.E+\-−K ]+", l): continue
    seen.add(l); out.append(l)
s = "\n".join(out)
a, b = int(sys.argv[2]), int(sys.argv[3])
print(s[a:b])
