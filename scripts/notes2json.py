# Convert a hand-written lecture note lecture note (notes/<id>.md) into data/revision/<id>.json.
# Usage: python3 -I scripts/notes2json.py LISTING_DIR notes/<id>.md ...
# LISTING_DIR holds <MODULE>.json files saved from /api/read?module=<MODULE>, used to turn file names into Moodle links.
#
# Format:
#   ---
#   id: SOCS0030-week-2
#   course: SOCS0030
#   week: Week 2
#   title: Vectors in engineering
#   lecturer: Name (optional)
#   kind: lecture | reading | document (optional)
#   sources: file name; file name        (original slides)
#   related: file name; file name        (worksheets, solutions, Q&A slides; optional)
#   ---
#   ## Summary            - bullet per line
#   ## Key ideas          - bullet per line
#   ## Notes              free Markdown: the full lecture notes
#   ## Topics             - topic :: subtopic; subtopic   (optional; feeds the topic tracker)
#   ## Flashcards         - term :: definition
#   ## Questions          - question :: model answer
#   ## Quiz               - question | *correct option | option | option :: why
import json, os, random, re, sys, datetime

listing_dir, files = sys.argv[1], sys.argv[2:]
here = os.path.dirname(os.path.abspath(__file__))
out_dir = os.path.join(here, "..", "data", "revision")


def links(course):
    p = os.path.join(listing_dir, f"{course}.json")
    if not os.path.exists(p):
        return {}
    m = {}
    for s in json.load(open(p)):
        for f in s["files"]:
            m.setdefault(f["name"], f["file"])
    return m


for path in files:
    text = open(path, encoding="utf8").read()
    head, body = re.match(r"---\n(.*?)\n---\n(.*)", text, re.S).groups()
    meta = dict(re.match(r"(\w+):\s*(.*)", l).groups() for l in head.splitlines() if l.strip())
    parts = {k.strip().lower(): v for k, v in re.findall(r"^## (Summary|Key ideas|Notes|Topics|Flashcards|Questions|Quiz)\s*\n(.*?)(?=^## (?:Summary|Key ideas|Notes|Topics|Flashcards|Questions|Quiz)\s*$|\Z)", body, re.S | re.M)}
    bullets = lambda k: [l[2:].strip() for l in parts.get(k, "").splitlines() if l.startswith("- ")]
    pairs = lambda k: [tuple(x.strip() for x in b.split(" :: ", 1)) for b in bullets(k)]
    L = links(meta["course"])
    refs = lambda k: [dict(name=n, file=L[n]) if n in L else dict(name=n) for n in (x.strip() for x in meta.get(k, "").split(";")) if n]
    missing = [r["name"] for r in refs("sources") + refs("related") if "file" not in r]
    if missing:
        print(f"  warning {meta['id']}: no Moodle link for {missing}")
    quiz = []
    for i, b in enumerate(bullets("quiz")):
        q, why = b.split(" :: ", 1)
        q, *opts = [x.strip() for x in q.split(" | ")]
        correct = next(o[1:] for o in opts if o.startswith("*"))
        opts = [o.lstrip("*") for o in opts]
        random.Random(meta["id"] + str(i)).shuffle(opts)
        quiz.append(dict(question=q, options=opts, answer=opts.index(correct), why=why.strip()))
    w = dict(id=meta["id"], course=meta["course"], week=meta["week"], title=meta["title"],
             summary=bullets("summary"), notes=parts.get("notes", "").strip(), keyIdeas=bullets("key ideas"),
             flashcards=[dict(term=a, definition=b) for a, b in pairs("flashcards")],
             seminarQuestions=[dict(question=a, modelAnswer=b) for a, b in pairs("questions")],
             quiz=quiz, sources=[r["name"] for r in refs("sources")], sourceFiles=refs("sources"),
             related=refs("related"), kind=meta.get("kind", "lecture"),
             topics=[dict(name=n.strip(), subtopics=[x.strip() for x in (rest[0] if rest else '').split(';') if x.strip()]) for n, *rest in (b.split(' :: ', 1) for b in bullets('topics'))],
             created=meta.get("created", datetime.date.today().isoformat()))
    if meta.get("lecturer"):
        w["lecturer"] = meta["lecturer"]
    json.dump(w, open(os.path.join(out_dir, f"{w['id']}.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)
    print(f"{w['id']}: {len(w['notes'])} chars notes, {len(w['flashcards'])} cards, {len(quiz)} quiz")
