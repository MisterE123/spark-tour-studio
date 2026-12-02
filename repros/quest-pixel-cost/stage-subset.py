"""Stage a frozen level-0 subset for the Quest pixel-cost bench.

Usage: stage-subset.py <export root> <output data dir> <anchor.json> [--limit N] [--level L]

Keeps the captured leaves nearest the recorded head until N splats are selected (all
captured leaves when --limit is omitted). --level stages a coarser LoD level of those
leaves instead of level 0; the staged manifest presents it as its only level. The
export is only read.
"""
import json, shutil, sys
from pathlib import Path

args = sys.argv[1:]
limit, level = None, "0"
if "--limit" in args:
    i = args.index("--limit"); limit = int(args[i + 1]); del args[i:i + 2]
if "--level" in args:
    i = args.index("--level"); level = str(int(args[i + 1])); del args[i:i + 2]
root, dest, anchor_path = map(Path, args[:3])
a = json.loads(anchor_path.read_text(encoding="utf-8-sig"))
src = (root / a["src"]).resolve()
manifest = json.loads(src.read_text(encoding="utf-8-sig"))
if manifest.get("environment"):
    raise ValueError("Include environment in the reference")
dest.mkdir(parents=True, exist_ok=True)
if any(dest.iterdir()):
    raise ValueError(f"Use a fresh data directory: {dest}")

leaves = []
def walk(node):
    if "lods" in node: leaves.append(node)
    else:
        for child in reversed(node["children"]): walk(child)
walk(manifest["tree"])

m, head = a["asset"], a["head"][12:15]
def world(p):  # column-major 4x4 times point
    return [m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k] for k in range(3)]
def rank(row):
    b = leaves[row["leaf"]]["bound"]
    corners = [world([x, y, z]) for x in (b["min"][0], b["max"][0]) for y in (b["min"][1], b["max"][1]) for z in (b["min"][2], b["max"][2])]
    lo = [min(c[k] for c in corners) for k in range(3)]; hi = [max(c[k] for c in corners) for k in range(3)]
    d = sum(max(lo[k] - head[k], 0, head[k] - hi[k]) ** 2 for k in range(3)) ** 0.5
    return (d, (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]))

rows = a["ranges"]
if level != "0":
    rows = [{"leaf": r["leaf"], **{k: leaves[r["leaf"]]["lods"][level][k] for k in ("offset", "count")},
             "file": manifest["filenames"][leaves[r["leaf"]]["lods"][level]["file"]]} for r in rows if level in leaves[r["leaf"]]["lods"]]
if limit is not None:
    kept, total = [], 0
    for row in sorted(rows, key=rank):
        if total >= limit: break
        kept.append(row); total += row["count"]
    keep = {id(r) for r in kept}
    rows = [r for r in rows if id(r) in keep]  # preserve the captured order

names, selected = [], []
for row in rows:
    leaf = leaves[row["leaf"]]
    ref = dict(leaf["lods"][level])
    original = manifest["filenames"][ref["file"]]
    assert original == row["file"] and ref["count"] == row["count"] and ref["offset"] == row["offset"]
    if original not in names:
        names.append(original)
        path = (src.parent / original).resolve()
        assert path.is_relative_to(src.parent) and path.parent != src.parent
        target = dest / Path(original).parent
        target.mkdir(parents=True)
        meta = json.loads(path.read_text())
        for filename in [path.name] + [f for v in meta.values() if isinstance(v, dict) for f in v.get("files", [])]:
            inp = (path.parent / filename).resolve()
            assert inp.parent == path.parent
            shutil.copyfile(inp, target / filename)
    ref["file"] = names.index(original)
    selected.append({"bound": leaf["bound"], "lods": {"0": ref}})

count = sum(r["count"] for r in rows)
out = {"lodLevels": 1, "filenames": names,
       "tree": {"bound": manifest["tree"]["bound"], "children": selected}, "counts": [count]}
(dest / "lod-meta.json").write_text(json.dumps(out))
a["ranges"] = rows
(dest / "anchor.json").write_text(json.dumps(a))
print(dest.name, "files", len(names), "leaves", len(rows), "splats", count)
