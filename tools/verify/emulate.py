"""Independent emulators for every export format.

Each emulator executes the *exported file* (not the app's model) scan by scan and its outputs are compared
with the app simulator's trace. A mismatch means the exported program does not mean what the editor shows.
"""
import json, re, sys, glob, os
import xml.etree.ElementTree as ET

DT = 10


class Base:
    def __init__(self):
        self.bits, self.words, self.tim, self.cnt, self.edge = {}, {}, {}, {}, {}
        self.first = True

    def timer(self, key, inp, preset_ms, dt):
        t = self.tim.setdefault(key, {'acc': 0, 'done': False})
        if inp:
            t['acc'] = min(preset_ms, t['acc'] + dt); t['done'] = t['acc'] >= preset_ms
        else:
            t['acc'] = 0; t['done'] = False

    def counter(self, key, cu, reset, preset):
        c = self.cnt.setdefault(key, {'cv': 0, 'done': False, 'prev': False})
        if reset: c['cv'] = 0
        elif cu and not c['prev']: c['cv'] = min(c['cv'] + 1, 32767)
        c['done'] = c['cv'] >= preset
        c['prev'] = cu

    def rising(self, key, v):
        p = self.edge.get(key, False); self.edge[key] = v; return v and not p

    def falling(self, key, v):
        p = self.edge.get(key, False); self.edge[key] = v; return (not v) and p


def cmp(op, a, b):
    return {'=': a == b, '<>': a != b, '>': a > b, '>=': a >= b, '<': a < b, '<=': a <= b}[op]


# ----------------------------------------------------------------------------- Omron (.cxp → .cxt → mnemonic)
def cxp_rungs(cxp_bytes):
    """Explode a .cxp, then pull the mnemonic text of every rung in program order."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from explode import explode
    text = explode(cxp_bytes).decode('utf-8-sig')
    blocks = re.findall(r'SL:=\r?\n\$\?St\$Bk\?_#\[(\d+)\]\r?\n(.*?)\r?\n\$\?St\$Bk\?_#\[\1\]', text, re.S)
    rungs = []
    for _, body in blocks:
        rungs.append([l.strip() for l in body.splitlines() if l.strip() and not l.strip().startswith("'")])
    return rungs


class Omron(Base):
    FLAGS = ('P_EQ', 'P_GT', 'P_LT')

    def __init__(self, rungs):
        super().__init__(); self.rungs = rungs; self.flags = {}

    def val(self, o):
        if o.startswith('&'): return int(o[1:])
        if o.startswith('#'): return int(o[1:])
        if re.fullmatch(r'T\d{3}', o): return self.tim.get(o, {}).get('done', False)
        if re.fullmatch(r'C\d{3}', o): return self.cnt.get(o, {}).get('done', False)
        if o == 'P_On': return True
        if o == 'P_Off': return False
        if o in self.FLAGS: return self.flags.get(o, False)
        if re.fullmatch(r'D\d+', o) or re.fullmatch(r'\d+', o): return self.words.get(o, 0)
        return self.bits.get(o, False)

    def scan(self, dt):
        for ri, lines in enumerate(self.rungs):
            acc, stack = False, []
            for li, l in enumerate(lines):
                key = (ri, li)
                w = l.split()
                m = re.fullmatch(r'(LD|AND|OR)(NOT)?', w[0])
                if m:
                    v = bool(self.val(w[1]))
                    if m.group(2): v = not v
                    if m.group(1) == 'LD': stack.append(acc); acc = v
                    elif m.group(1) == 'AND': acc = acc and v
                    else: acc = acc or v
                elif w[0] == 'ANDLD': acc = stack.pop() and acc
                elif w[0] == 'ORLD': acc = stack.pop() or acc
                elif w[0] == 'OUT': self.bits[w[1]] = acc
                elif w[0] == 'SET':
                    if acc: self.bits[w[1]] = True
                elif w[0] == 'RSET':
                    if acc: self.bits[w[1]] = False
                elif w[0] == 'DIFU(013)': self.bits[w[1]] = self.rising(key, acc)
                elif w[0] == 'DIFD(014)': self.bits[w[1]] = self.falling(key, acc)
                elif w[0] == 'CMP(020)':
                    if acc:
                        a, b = self.val(w[1]), self.val(w[2])
                        self.flags = {'P_EQ': a == b, 'P_GT': a > b, 'P_LT': a < b}
                elif w[0] == 'TIM':
                    assert re.fullmatch(r'\d{3}', w[1]) and re.fullmatch(r'#\d{1,4}', w[2]), l
                    self.timer('T' + w[1], acc, int(w[2][1:]) * 100, dt)
                elif w[0] == 'CNT':
                    cu = stack.pop(); self.counter('C' + w[1], cu, acc, int(w[2][1:]))
                elif w[0] == 'MOV(021)':
                    if acc: self.words[w[2]] = self.val(w[1])
                elif w[0] in ('++(590)', '--(592)'):
                    if acc: self.words[w[1]] = self.words.get(w[1], 0) + (1 if w[0].startswith('++') else -1)
                elif w[0] in ('+(400)', '-(410)', '*(420)', '/(430)'):
                    if acc:
                        a, b = self.val(w[1]), self.val(w[2]); op = w[0][0]
                        self.words[w[3]] = {'+': a + b, '-': a - b, '*': a * b, '/': a // b if b else self.words.get(w[3], 0)}[op]
                elif w[0] == 'END(001)': return
                else: raise ValueError('Omron: unknown line ' + l)
            assert len(stack) <= 1, f'stack not balanced in rung {ri}: {lines}'


# ----------------------------------------------------------------------------- Mitsubishi IL
def gx_csv_rows(raw):
    """Rebuild instructions from a GX Works program CSV (UTF-16LE, TAB, quoted, continuation rows)."""
    assert raw.startswith(b'\xff\xfe'), 'missing UTF-16LE BOM'
    text = raw.decode('utf-16')
    assert '\r\n' in text and '\n' not in text.replace('\r\n', ''), 'line endings must be CRLF'
    rows = [[c[1:-1] for c in l.split('\t')] for l in text.split('\r\n') if l]
    assert rows[2][0] == 'Step No.' and all(len(r) == 7 for r in rows[2:]), 'bad header/columns'
    out = []
    for r in rows[3:]:
        if r[2]: out.append([r[2]] + ([r[3]] if r[3] else []))
        else: out[-1].append(r[3])
    for w in out:
        if w[0] in ('SET', 'RST') and len(w) != 2: raise ValueError('SET/RST take one operand')
    return out


class Mitsu(Base):
    def __init__(self, rows):
        super().__init__(); self.lines = rows
        self.cpre = {}

    def val(self, o):
        if o.startswith('K'): return int(o[1:])
        if o in ('M8000', 'SM400'): return True
        if re.fullmatch(r'T\d+', o): return self.tim.get(o, {}).get('done', False)
        if re.fullmatch(r'C\d+', o): return self.cnt.get(o, {}).get('done', False)
        if o.startswith('D') or o.startswith('SD'): return self.words.get(o, 0)
        return self.bits.get(o, False)

    def scan(self, dt):
        acc, stack = False, []
        for i, w in enumerate(self.lines):
            ins = w[0]
            mc = re.fullmatch(r'(LD|AND|OR)(=|<>|>=|<=|>|<)', ins)
            ml = re.fullmatch(r'(LD|AND|OR)(I|P|F)?', ins) or ({'ANI': None}.get(ins) if False else None)
            if ins == 'ANI': ml = re.fullmatch(r'(AND)(I)', 'ANDI')
            if mc:
                v = cmp(mc.group(2), self.val(w[1]), self.val(w[2])); op = mc.group(1)
            elif ml:
                v = bool(self.val(w[1])); mod = ml.group(2)
                if mod == 'I': v = not v
                if mod == 'P': v = self.rising(i, v)
                if mod == 'F': v = self.falling(i, v)
                op = ml.group(1)
            else:
                op = None
            if op == 'LD': stack.append(acc); acc = v; continue
            if op == 'AND': acc = acc and v; continue
            if op == 'OR': acc = acc or v; continue
            if ins == 'ANB': acc = stack.pop() and acc
            elif ins == 'ORB': acc = stack.pop() or acc
            elif ins == 'OUT' and len(w) == 3 and w[1].startswith('T'): self.timer(w[1], acc, int(w[2][1:]) * 100, dt)
            elif ins == 'OUT' and len(w) == 3 and w[1].startswith('C'):
                self.cpre[w[1]] = int(w[2][1:])
                c = self.cnt.setdefault(w[1], {'cv': 0, 'done': False, 'prev': False})
                if acc and not c['prev']: c['cv'] = min(c['cv'] + 1, 32767)
                c['prev'] = acc; c['done'] = c['cv'] >= self.cpre[w[1]]
            elif ins == 'OUT': self.bits[w[1]] = acc
            elif ins == 'SET':
                if acc: self.bits[w[1]] = True
            elif ins == 'RST':
                if acc:
                    if w[1].startswith('C'): c = self.cnt.setdefault(w[1], {'cv': 0, 'done': False, 'prev': False}); c['cv'] = 0; c['done'] = False
                    else: self.bits[w[1]] = False
            elif ins == 'MOV':
                if acc: self.words[w[2]] = self.val(w[1])
            elif ins in ('INC', 'DEC'):
                if acc: self.words[w[1]] = self.words.get(w[1], 0) + (1 if ins == 'INC' else -1)
            elif ins in ('ADD', 'SUB', 'MUL', 'DIV'):
                if acc:
                    a, b = self.val(w[1]), self.val(w[2])
                    self.words[w[3]] = {'ADD': a + b, 'SUB': a - b, 'MUL': a * b, 'DIV': a // b if b else 0}[ins]
            elif ins == 'END': break
            else: raise ValueError('Mitsubishi: unknown ' + ' '.join(w))


# ----------------------------------------------------------------------------- M221 (.smbp)
class M221(Base):
    def __init__(self, xml):
        super().__init__()
        root = ET.fromstring(xml.lstrip('﻿'))
        self.rungs = [[re.sub(r'\s+', ' ', il.text.strip()) for il in r.iter('InstructionLine')] for r in root.iter('RungEntity')]
        self.tpre = {}
        for tm in root.iter('TimerTM'):
            base = {'OneSecond': 1000}[tm.find('Base').text]
            self.tpre[tm.find('Address').text] = int(tm.find('Preset').text) * base
        self.cpre = {}

    def bit(self, o):
        if o.endswith('.Q'): return self.tim.get(o[:-2], {}).get('done', False)
        if o.endswith('.D'): return self.cnt.get(o[:-2], {}).get('done', False)
        if o == '%S13': return self.first
        return self.bits.get(o, False)

    def word(self, o):
        if re.fullmatch(r'-?\d+', o): return int(o)
        if o.endswith('.V'):
            k = o[:-2]
            return self.cnt.get(k, {}).get('cv', 0) if k.startswith('%C') else self.tim.get(k, {}).get('acc', 0) // 100
        return self.words.get(o, 0)

    def expr(self, e):
        m = re.fullmatch(r'(.+?)([+\-*/])(.+)', e)
        if not m: return self.word(e)
        a, b = self.word(m.group(1)), self.word(m.group(3))
        return {'+': a + b, '-': a - b, '*': a * b, '/': a // b if b else 0}[m.group(2)]

    def leaf(self, key, op, sfx, operand):
        if operand.startswith('['):
            m = re.fullmatch(r'\[(.+?)(<>|>=|<=|=|>|<)(.+)\]', operand)
            return cmp(m.group(2), self.word(m.group(1)), self.word(m.group(3)))
        v = self.bit(operand)
        if sfx == 'N': v = not v
        if sfx == 'R': v = self.rising(key, v)
        if sfx == 'F': v = self.falling(key, v)
        return v

    def scan(self, dt):
        for ri, lines in enumerate(self.rungs):
            acc, stack, blk = False, [], None
            for li, l in enumerate(lines):
                key = (ri, li)
                m = re.fullmatch(r'(LD|AND|OR)([NRF]?) (.+)', l)
                mp = re.fullmatch(r'(AND|OR)\( (.+)', l)
                if mp:
                    stack.append((acc, mp.group(1))); acc = self.leaf(key, 'LD', '', mp.group(2)); continue
                if l == ')':
                    prev, op = stack.pop(); acc = (prev and acc) if op == 'AND' else (prev or acc); continue
                if m and not l.startswith('LD Q'):
                    v = self.leaf(key, m.group(1), m.group(2), m.group(3))
                    acc = v if m.group(1) == 'LD' else (acc and v) if m.group(1) == 'AND' else (acc or v)
                    continue
                w = l.split()
                if w[0] == 'BLK': blk = {'name': w[1], 'in': False, 'r': False, 'cu': False}
                elif w[0] == 'IN': blk['in'] = acc
                elif w[0] == 'R' and len(w) == 1: blk['r'] = acc
                elif w[0] in ('CU', 'CD'): blk['cu'] = acc
                elif w[0] == 'END_BLK':
                    n = blk['name']
                    if n.startswith('%TM'): self.timer(n, blk['in'], self.tpre[n], dt)
                    else: self.counter(n, blk['cu'], blk['r'], self.cpre.get(n, 0))
                    blk = None
                elif w[0] == 'ST': self.bits[w[1]] = acc
                elif w[0] == 'S':
                    if acc: self.bits[w[1]] = True
                elif w[0] == 'R':
                    if acc: self.bits[w[1]] = False
                elif l.startswith('['):
                    if acc:
                        dst, e = l[1:-1].split(':=')
                        if dst.endswith('.P'): self.cpre[dst[:-2]] = self.expr(e)
                        else: self.words[dst] = self.expr(e)
                else: raise ValueError('M221: unknown ' + l)
        self.first = False


# ----------------------------------------------------------------------------- PLCopen LD graph
NS = '{http://www.plcopen.org/xml/tc6_0201}'


class PLCopenLD(Base):
    def __init__(self, xml):
        super().__init__()
        root = ET.fromstring(xml)
        ld = root.find(f'.//{NS}LD')
        if ld is None: raise SkipTest('no LD body')
        self.elems = list(ld)
        self.byid = {e.get('localId'): e for e in self.elems}
        self.rungs, cur = [], None
        for e in self.elems:
            if e.tag == NS + 'leftPowerRail': cur = []; self.rungs.append(cur)
            cur.append(e)

    def var(self, name):
        if name.endswith('.Q'):
            n = name[:-2]
            return self.tim.get(n, self.cnt.get(n, {})).get('done', False)
        if name == 'FALSE': return False
        if name == 'TRUE': return True
        return self.bits.get(name, False)

    def power_in(self, cp, memo):
        vals = [self.power_out(c.get('refLocalId'), memo) for c in cp.findall(NS + 'connection')]  # no short-circuit: every contact is scanned
        return any(vals)

    def power_out(self, lid, memo):
        if lid in memo: return memo[lid]
        e = self.byid[lid]
        t = e.tag[len(NS):]
        if t == 'leftPowerRail': v = True
        elif t == 'contact':
            p = self.power_in(e.find(NS + 'connectionPointIn'), memo)
            x = self.var(e.find(NS + 'variable').text)
            if e.get('negated') == 'true': x = not x
            if e.get('edge') == 'rising': x = self.rising(lid, x)
            if e.get('edge') == 'falling': x = self.falling(lid, x)
            v = p and x
        elif t == 'coil': v = self.power_in(e.find(NS + 'connectionPointIn'), memo)
        elif t == 'block': v = self.blockq.get(lid, False)
        else: raise ValueError(t)
        memo[lid] = v
        return v

    def scan(self, dt):
        self.blockq = getattr(self, 'blockq', {})
        for rung in self.rungs:
            memo, acts = {}, []
            for e in rung:
                t = e.tag[len(NS):]
                if t == 'coil':
                    acts.append((e, self.power_in(e.find(NS + 'connectionPointIn'), memo)))
                elif t == 'block':
                    ins = {v.get('formalParameter'): v for v in e.find(NS + 'inputVariables')}
                    first = 'IN' if 'IN' in ins else 'CU'
                    acts.append((e, self.power_in(ins[first].find(NS + 'connectionPointIn'), memo), ins))
            for a in acts:
                e = a[0]
                if e.tag == NS + 'coil':
                    name = e.find(NS + 'variable').text
                    st = e.get('storage')
                    if st == 'set':
                        if a[1]: self.bits[name] = True
                    elif st == 'reset':
                        if a[1]: self.bits[name] = False
                    else: self.bits[name] = a[1]
                else:
                    ins, inst = a[2], e.get('instanceName')
                    def expr(param):
                        ref = ins[param].find(NS + 'connectionPointIn').find(NS + 'connection').get('refLocalId')
                        return self.byid[ref].find(NS + 'expression').text
                    if e.get('typeName') == 'TON':
                        self.timer(inst, a[1], int(re.fullmatch(r'T#(\d+)ms', expr('PT')).group(1)), dt)
                        self.blockq[e.get('localId')] = self.tim[inst]['done']
                    elif e.get('typeName') == 'CTU':
                        self.counter(inst, a[1], self.var(expr('RESET')), int(expr('PV')))
                        self.blockq[e.get('localId')] = self.cnt[inst]['done']
                    else: raise ValueError(e.get('typeName'))


class SkipTest(Exception):
    pass


def run(emu, trace, brand):
    tags = {t['name']: t for t in trace['tags']}
    emu.scan(0)
    bad = 0; first = None
    for k, step in enumerate(trace['steps']):
        for n, v in step['inputs'].items(): emu.bits[tags[n]['addr'][brand]] = v
        for n, v in step.get('analog', {}).items(): emu.words[tags[n]['addr'][brand]] = v
        for _ in range(step['ms'] // DT): emu.scan(DT)
        for n, v in step['outputs'].items():
            a = tags[n]['addr'][brand]
            got = emu.bits.get(a, False)
            if got != v:
                bad += 1
                if first is None: first = (k, n, a, v, got)
        for n, v in step['words'].items():
            a = tags[n]['addr'][brand]
            if emu.words.get(a, 0) != v:
                bad += 1
                if first is None: first = (k, n, a, v, emu.words.get(a, 0))
    return bad, first


if __name__ == '__main__':
    out = sys.argv[1]
    total_fail = 0
    for tr in sorted(glob.glob(out + '/traces/*.json')):
        if tr.endswith('.m221.json'): continue
        tid = os.path.basename(tr)[:-5]
        trace = json.load(open(tr))
        trace_m221 = json.load(open(tr[:-5] + '.m221.json'))
        checks = [
            ('Omron .cxp', lambda: Omron(cxp_rungs(open(glob.glob(f'{out}/omron-cxp/{tid}--*.cxp')[0], 'rb').read())), trace, 'omron'),
            ('GX Works2 CSV', lambda: Mitsu(gx_csv_rows(open(glob.glob(f'{out}/gx2/{tid}--*-gxw2.csv')[0], 'rb').read())), trace, 'fx3'),
            ('GX Works3 CSV', lambda: Mitsu(gx_csv_rows(open(glob.glob(f'{out}/gx3/{tid}--*-gxw3.csv')[0], 'rb').read())), trace, 'fx5'),
            ('M221 .smbp', lambda: M221(open(glob.glob(f'{out}/m221/{tid}--*.smbp')[0], encoding='utf-8').read()), trace_m221, 'm221'),
            ('PLCopen LD', lambda: PLCopenLD(open(glob.glob(f'{out}/plcopen/{tid}--*-plcopen.xml')[0]).read()), trace, 'iec'),
        ]
        res = []
        for name, mk, t, brand in checks:
            try:
                bad, first = run(mk(), t, brand)
                res.append(f'{name}: {"OK" if not bad else f"FAIL {bad} {first}"}')
                total_fail += bool(bad)
            except SkipTest as e:
                res.append(f'{name}: n/a ({e})')
        print(f'{tid:15s} ' + ' | '.join(res))
    print('FAILURES:', total_fail)
    sys.exit(1 if total_fail else 0)
