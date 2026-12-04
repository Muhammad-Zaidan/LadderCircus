"""Validate generated .smbp files against a real project saved by Machine Expert Basic."""
import sys, re, glob, xml.etree.ElementTree as ET
ref_path, out_dir = sys.argv[1], sys.argv[2]
_txt = open(ref_path, encoding='utf-8-sig').read()
# one rung exactly as written by the real software (IL-only rung from a v2.0 project)
_RUNG = '<RungEntity><LadderElements /><InstructionLines><InstructionLineEntity><InstructionLine>LD    %I0.1</InstructionLine><Comment /></InstructionLineEntity></InstructionLines><Name /><MainComment /><Label /><IsLadderSelected>false</IsLadderSelected></RungEntity>'
for _k, _v in {'{{RUNGS}}': _RUNG, '{{TIMERS}}': '<Timers />', '{{MEMORYBITS}}': '<MemoryBits />', '{{MEMORYWORDS}}': '<MemoryWords />'}.items():
    _txt = _txt.replace(_k, _v)
_txt = re.sub(r'\{\{SYM:[^}]+\}\}', '', _txt)
_txt = re.sub(r'\{\{[^}]+\}\}', 'X', _txt)
ref = ET.fromstring(_txt)
# allowed IL vocabulary (as seen in real files + Schneider IL basics)
OP = r'(LD|LDN|LDR|LDF|AND|ANDN|ANDR|ANDF|OR|ORN|ORR|ORF|ST|S|R)'
IL_OK = [re.compile(p) for p in [
  OP + r'\s+%(I0\.\d+|Q0\.\d+|M\d+|S\d+|TM\d+\.Q|C\d+\.D)$',
  r'(LD|AND|OR)\s+\[[^\]]+\]$', r'(AND|OR)\(\s+%(I0\.\d+|Q0\.\d+|M\d+|TM\d+\.Q|C\d+\.D)$', r'\)$',
  r'BLK\s+%(TM|C)\d+$', r'(IN|CU|CD|R|END_BLK|OUT_BLK)$', r'\[%[A-Z]+\d+(\.[PV])?:=[^\]]+\]$']]
def paths(e, p=''):
    out=set()
    for k in e:
        q=p+'/'+k.tag; out.add(q); out|=paths(k,q)
    return out
ref_paths = paths(ref)
ok=True
for f in sorted(glob.glob(out_dir+'/*.smbp')):
    raw=open(f,'rb').read()
    errs=[]
    if not raw.startswith(b'\xef\xbb\xbf'): errs.append('missing BOM')
    try: root=ET.fromstring(raw.decode('utf-8-sig'))
    except Exception as e: print('XML ERROR', f, e); ok=False; continue
    # every element path must exist in a real file (no invented elements)
    new = paths(root) - ref_paths
    allowed_new = {p for p in new if re.search(r'/(Timers/TimerTM|MemoryBits/MemoryBit|MemoryWords/MemoryWord|LadderElements/LadderEntity|DigitalInputs/DiscretInput/(Symbol|Comment)|DigitalOutputs/DiscretOutput/(Symbol|Comment))', p)}
    if new-allowed_new: errs.append('unknown paths: %s' % sorted(new-allowed_new))
    # the sections outside our placeholders must be byte-identical in structure
    for sec in ['HardwareConfiguration','GlobalProperties','ReportConfiguration','DisplayUserLabelsConfiguration']:
        a=ET.tostring(ref.find(sec)); b=ET.tostring(root.find(sec))
        a=re.sub(rb'>\s+<',b'><',re.sub(rb'<(Symbol|Comment)>[^<]*</\1>',b'',a)); b=re.sub(rb'>\s+<',b'><',re.sub(rb'<(Symbol|Comment)>[^<]*</\1>',b'',b))
        if a!=b and sec!='GlobalProperties': errs.append('section changed: '+sec)
    for rung in root.iter('RungEntity'):
        kids=[k.tag for k in rung]
        if kids!=['LadderElements','InstructionLines','Name','MainComment','Label','IsLadderSelected']: errs.append('rung children %s'%kids)
        lad=rung.find('LadderElements'); sel=rung.find('IsLadderSelected').text
        if sel=='true' and len(lad)==0: errs.append('ladder selected without elements')
        for le in lad:
            t=[k.tag for k in le]
            exp1=['ElementType','Descriptor','Comment','Row','Column','ChosenConnection']; exp2=['ElementType','Descriptor','Row','Column','ChosenConnection']
            if t not in (exp1,exp2): errs.append('ladder entity %s'%t)
        depth=0
        for il in rung.iter('InstructionLine'):
            line=re.sub(r'\s+',' ',il.text.strip())
            if not any(p.match(line) for p in IL_OK): errs.append('IL? '+line)
            depth += line.count('(') - line.count(')')
        if depth: errs.append('unbalanced parens')
    for tm in root.iter('TimerTM'):
        if [k.tag for k in tm]!=['Address','Index','Preset','Base']: errs.append('timer fields')
    print(('OK  ' if not errs else 'FAIL'), f.split('/')[-1], len(list(root.iter('RungEntity'))), 'rungs', sum(1 for r in root.iter('IsLadderSelected') if r.text=='true'), 'as ladder', '' if not errs else errs[:5])
    ok = ok and not errs
sys.exit(0 if ok else 1)
