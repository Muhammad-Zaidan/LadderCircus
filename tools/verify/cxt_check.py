"""Structural checks for CX-Programmer projects (.cxp → .cxt).
Usage: cxt_check.py <dir with .cxp files> [reference .cxp saved by CX-Programmer]"""
import sys, os, re, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from explode import explode

def skeleton(text):
    """Key/BEGIN/END sequence with program content (rungs, list rows, values) removed."""
    out, skip = [], 0
    lines = text.split('\r\n')
    i = 0
    while i < len(lines):
        l = lines[i].strip()
        if re.match(r'^\$\?St\$Bk\?_#\[(\d+)\]$', l):          # multi-line block: skip to its closing id
            bid = l; i += 1
            while lines[i].strip() != bid: i += 1
            i += 1; continue
        if re.match(r'^R\[\d+\]:=$', l):                       # a rung: skip the whole BEGIN..END
            depth = 0; i += 1
            while True:
                t = lines[i].strip()
                if t == 'BEGIN': depth += 1
                if t == 'END;': depth -= 1
                i += 1
                if depth == 0: break
            out.append('R[]'); continue
        if l.startswith('BEGIN_LIST_'):
            while not lines[i].strip().startswith('END_LIST_'): i += 1
            out.append('LIST'); i += 1; continue
        m = re.match(r'^([A-Za-z0-9_\[\]]+):=', l)
        key = re.sub(r'\[\d+\]', '[]', m.group(1)) if m else l
        if key not in ('Created', 'Modified'): out.append(key)
        i += 1
    # collapse runs of rungs
    res = []
    for k in out:
        if k == 'R[]' and res and res[-1] == 'R[]': continue
        res.append(k)
    return res

def rules(text):
    errs = []
    if not text.lstrip('﻿').startswith('CXProgVer:='): errs.append('bad start')
    if '\n' in text.replace('\r\n', ''): errs.append('bare LF line ending')
    depth = 0
    for l in text.split('\r\n'):
        t = l.strip()
        if t == 'BEGIN': depth += 1
        elif t == 'END;': depth -= 1
        if depth < 0: errs.append('END without BEGIN'); break
    if depth: errs.append(f'unbalanced BEGIN/END ({depth})')
    ids = re.findall(r'\$\?St\$Bk\?_#\[(\d+)\]', text)
    lids = re.findall(r'(?:BEGIN|END)_LIST_\$#\[(\d+)\]', text)
    if any(ids.count(x) != 2 for x in set(ids)): errs.append('block ids not paired')
    if any(lids.count(x) != 2 for x in set(lids)): errs.append('list ids not paired')
    if set(ids) & set(lids): errs.append('block/list id reused')
    for m in re.finditer(r'RC:=(\d+);(.*?)\r\n     END;', text, re.S):
        n = len(re.findall(r'^\s*R\[\d+\]:=', m.group(2), re.M))
        if n != int(m.group(1)): errs.append(f'RC {m.group(1)} but {n} rungs')
    vm = re.search(r'VariableList:=\r\n\s*BEGIN_LIST_\$#\[\d+\]\r\n(.*?)END_LIST_.*?VariableCount:=(\d+);', text, re.S)
    rows = [r for r in vm.group(1).split('\r\n') if r.strip()]
    if len(rows) != int(vm.group(2)): errs.append('VariableCount mismatch')
    for r in rows:
        if not re.fullmatch(r'\s*[A-Za-z_]\w*,[^,]+,(BOOL|INT|CHANNEL|WORD|UINT),,[^,;]*;', r): errs.append('bad symbol row: ' + r.strip())
    for body in re.findall(r'SL:=\r\n\$\?St\$Bk\?_#\[(\d+)\]\r\n(.*?)\r\n\$\?St\$Bk\?_#\[\1\]', text, re.S):
        for l in body[1].split('\r\n'):
            if re.match(r'^(LD|AND|OR) NOT\b', l): errs.append('space in NOT contact: ' + l)
    return errs

if __name__ == '__main__':
    ref = skeleton(explode(open(sys.argv[2], 'rb').read()).decode('utf-8-sig')) if len(sys.argv) > 2 else None
    bad = 0
    for f in sorted(glob.glob(sys.argv[1] + '/*.cxp')):
        raw = explode(open(f, 'rb').read())
        text = raw.decode('utf-8')
        errs = rules(text)
        if not raw.startswith(b'\xef\xbb\xbf'): errs.append('missing BOM')
        txt = open(f[:-4] + '.cxt', 'rb').read()
        if txt != raw: errs.append('.cxt differs from exploded .cxp')
        if ref is not None:
            sk = skeleton(text.lstrip('﻿'))
            if sk != ref:
                import difflib
                errs.append('skeleton differs: ' + ' '.join(list(difflib.unified_diff(ref, sk, lineterm='', n=0))[2:8]))
        print(('OK  ' if not errs else 'FAIL'), os.path.basename(f), errs[:4])
        bad += bool(errs)
    sys.exit(1 if bad else 0)
