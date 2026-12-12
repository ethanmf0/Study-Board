# Download Moodle files through the board API (key injected by the cloud proxy) and extract text.
# Usage: python3 -I scripts/fetch_slides.py WORKDIR "COURSE|filename" ...  (WORKDIR must contain slides.json from /api/slides)
import json, sys, urllib.request, subprocess, zipfile, re, os
S, B = sys.argv[1], os.environ["BOARD_URL"]  # e.g. https://<your-project>.vercel.app
def pptx_text(x):
    # keep slide text and equations (OMML <m:t>) in reading order; equations wrapped in [[ ]]
    x = re.sub(r"<mc:Fallback>.*?</mc:Fallback>", "", x, flags=re.S)
    x = re.sub(r"<m:oMath>", " [[", x); x = x.replace("</m:oMath>", "]] ")
    x = re.sub(r"<m:f>", "(", x); x = x.replace("</m:num>", ")/(").replace("</m:f>", ")")
    x = x.replace("</m:sup>", "").replace("<m:sup>", "^").replace("<m:sub>", "_")
    x = x.replace("</a:p>", "\n")
    t = re.sub(r"<(?!/?(?:a|m):t[ >])[^>]+>", "", x)
    t = re.sub(r"</?(?:a|m):t[^>]*>", "", t)
    import html
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", html.unescape(t))).strip()

want = [l.split("|") for l in sys.argv[2:]]  # course|filename
d = json.load(open(f"{S}/slides.json"))
proxy = urllib.request.ProxyHandler()
opener = urllib.request.build_opener()
for course, name in want:
    f = next((f for s in d["sections"] if s["course"].startswith(course) for f in s["files"] if f["filename"] == name), None)
    if not f: print("MISSING", name); continue
    out = f"{S}/slides/{name}"
    if not os.path.exists(out):
        data, part, parts = b"", 0, 1
        while part < parts:
            r = opener.open(urllib.request.Request(B + f["download"] + f"&part={part}", headers={"Authorization": "Bearer proxy-injected"}), timeout=120)
            parts = int(r.headers.get("X-Parts", 1)); data += r.read(); part += 1
        open(out, "wb").write(data)
    txt = f"{S}/text/{name}.txt"
    if name.lower().endswith(".pdf"):
        subprocess.run(["pdftotext", "-layout", out, txt])
    elif name.lower().endswith(".pptx"):
        z = zipfile.ZipFile(out); slides = sorted([n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)], key=lambda n: int(re.findall(r"\d+", n)[0]))
        open(txt, "w").write("\n\n".join(f"--- slide {i+1}\n" + pptx_text(z.read(n).decode("utf8")) for i, n in enumerate(slides)))
    print(f"{name}: {os.path.getsize(out)//1024}KB, {len(open(txt).read())} chars")
