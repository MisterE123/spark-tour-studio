"""Stage independent, private scene data from captured Quest frusta. Never write to the export."""
import json, os, sys, shutil
from pathlib import Path
root, output, anchors = map(Path, sys.argv[1:4])
for name in ['north','aerial']:
    a = json.loads((anchors / f'frozen-{name}-anchor.json').read_text(encoding='utf-8-sig'))
    src = (root / a['src']).resolve()
    manifest = json.loads(src.read_text(encoding='utf-8-sig'))
    if manifest.get('environment'): raise ValueError('Include environment in the reference')
    dest = output / name
    dest.mkdir(exist_ok=True, parents=True)
    if any(dest.iterdir()): raise ValueError(f'Use a fresh data directory: {dest}')
    children = []
    def walk(node):
        if 'lods' in node: children.append(node)
        else:
            for child in reversed(node['children']): walk(child)
    walk(manifest['tree'])
    names, selected = [], []
    for row in a['ranges']:
        leaf = children[row['leaf']]
        ref = leaf['lods']['0'].copy()
        original = manifest['filenames'][ref['file']]
        assert original == row['file'] and ref['count']==row['count'] and ref['offset']==row['offset']
        if original not in names:
            names.append(original)
            path=(src.parent/original).resolve()
            assert path.is_relative_to(src.parent) and path.parent!=src.parent
            target=dest/Path(original).parent
            target.mkdir(parents=True)
            meta=json.loads(path.read_text())
            for filename in [path.name]+[f for v in meta.values() if isinstance(v,dict) for f in v.get('files',[])]:
                inp=(path.parent/filename).resolve()
                assert inp.parent==path.parent
                try: os.link(inp,target/filename)
                except OSError: shutil.copyfile(inp,target/filename)
        ref['file']=names.index(original)
        selected.append({'bound':leaf['bound'],'lods':{'0':ref}})
    m={'lodLevels':1,'filenames':names,'tree':{'bound':manifest['tree']['bound'],'children':selected},'counts':[sum(r['count'] for r in a['ranges'])]}
    (dest/'lod-meta.json').write_text(json.dumps(m))
    (dest/'anchor.json').write_text(json.dumps(a))
    print(name,len(names),m['counts'])
licenses = output / 'licenses'
licenses.mkdir(exist_ok=True)
for notice in ['Radix-LICENSE.txt','Radix-PROVENANCE.json','Radix-SOGS-ADAPTER.md','three.txt']:
    shutil.copyfile(root / 'licenses' / notice, licenses / notice)
