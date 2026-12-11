import { addrIndex } from '../addressing';
import type { CompareOp, Leaf, LogicNode, Operand, Project } from '../types';
import { Ctx, csvCell, rootNode, slug, stackIL, type ExportResult, type ExportTarget } from './common';
import { implodeLiteral } from './implode';

/* ---------------------------------------------------------------------------
 * Omron CX-Programmer (CP1E / CP1L / CP1H / CP2E).
 * Dialect follows what CX-Programmer writes itself in .cxt files: LDNOT/ANDNOT/ORNOT, ANDLD/ORLD,
 * TIM nnn #sv (BCD, 0.1 s), CNT nnn #sv, function codes on special instructions.
 * Comparisons use CMP(020) + condition flags and edges use DIFU(013)/DIFD(014) on helper bits, because
 * those are available on every CP1 CPU (symbol comparisons and @LD are not on all of them).
 * ------------------------------------------------------------------------- */

export interface OmronRung { comment: string; lines: string[] }

const pad3 = (n: number) => n.toString().padStart(3, '0');

export function omronProgram(p: Project, c: Ctx): OmronRung[] {
  const rungs: OmronRung[] = [];
  // helper bits live in W90.00 upward, skipping anything the user already uses
  const used = new Set(Object.values(c.addr));
  let hw = 90 * 16;
  const helper = () => {
    let a: string;
    do { a = `W${Math.floor(hw / 16)}.${(hw % 16).toString().padStart(2, '0')}`; hw++; } while (used.has(a));
    used.add(a);
    return a;
  };
  const word = (o: Operand | undefined): string => {
    if (!o) return '&0';
    if ('value' in o) return `&${o.value}`;
    const k = c.kind(o.tag);
    if (k === 'timer' || k === 'counter') { c.warn('Nilai timer/counter Omron menghitung mundur dan berformat BCD; periksa compare yang memakainya.', 'Omron timer/counter values count down in BCD; check comparisons that use them.'); }
    return c.a(o.tag);
  };
  const bit = (tagId: string) => c.a(tagId);

  /** Replace compare and edge leaves by helper bits computed on rungs placed just before. */
  const lower = (n: LogicNode, title: string): LogicNode => {
    if (n.kind === 'series') return { ...n, items: n.items.map((x) => lower(x, title)) };
    if (n.kind === 'parallel') return { ...n, branches: n.branches.map((x) => lower(x, title)) };
    if (n.kind === 'compare') {
      const h = helper();
      const flags: Record<CompareOp, string[]> = {
        '=': ['LD P_EQ'], '<>': ['LDNOT P_EQ'], '>': ['LD P_GT'], '<': ['LD P_LT'],
        '>=': ['LD P_GT', 'OR P_EQ'], '<=': ['LD P_LT', 'OR P_EQ'],
      };
      rungs.push({ comment: `${title}: ${c.L('bandingkan', 'compare')}`, lines: ['LD P_On', `CMP(020) ${word(n.a)} ${word(n.b)}`] });
      rungs.push({ comment: `${title}: ${c.L('hasil bandingkan', 'compare result')} ${n.op}`, lines: [...flags[n.op], `OUT ${h}`] });
      return { kind: 'contact', id: n.id, tag: `@addr:${h}`, type: 'NO' };
    }
    if (n.kind === 'contact' && (n.type === 'P' || n.type === 'N')) {
      const h = helper();
      rungs.push({ comment: `${title}: ${c.L('tepi', 'edge')} ${n.type === 'P' ? '↑' : '↓'}`, lines: [`LD ${bit(n.tag)}`, `${n.type === 'P' ? 'DIFU(013)' : 'DIFD(014)'} ${h}`] });
      return { kind: 'contact', id: n.id, tag: `@addr:${h}`, type: 'NO' };
    }
    return n;
  };
  const leaf = (pos: 'LD' | 'AND' | 'OR', el: Leaf): string => {
    if (el.kind !== 'contact') throw new Error('unlowered compare');
    const a = el.tag.startsWith('@addr:') ? el.tag.slice(6) : bit(el.tag);
    return `${pos}${el.type === 'NC' ? 'NOT' : ''} ${a}`;
  };

  p.rungs.forEach((r, ri) => {
    const title = r.title || `Rung ${ri + 1}`;
    const comment = [r.title, r.comment].filter(Boolean).join(' - ');
    const root = rootNode(r.logic);
    const logic = root ? stackIL(lower(root, title), leaf, 'ANDLD', 'ORLD') : ['LD P_On'];
    const outs = r.outputs.filter((o) => o.kind !== 'counter');
    if (outs.length) {
      const lines = [...logic];
      for (const o of outs) {
        switch (o.kind) {
          case 'coil':
            lines.push(`${o.mode === 'out' ? 'OUT' : o.mode === 'set' ? 'SET' : 'RSET'} ${c.a(o.tag)}`);
            break;
          case 'timer': {
            if (o.type !== 'TON') c.warn(`Omron CP1 tidak punya ${o.type} bawaan; diexport sebagai TIM (on-delay).`, `Omron CP1 has no built-in ${o.type}; exported as TIM (on-delay).`);
            const sv = Math.round(o.presetMs / 100);
            if (sv > 9999) c.warn('Preset timer melebihi 999,9 detik dan dipotong.', 'Timer preset above 999.9 s was clipped.');
            if (o.presetMs % 100) c.warn('Preset timer Omron dibulatkan ke kelipatan 0,1 detik.', 'Omron timer presets are rounded to 0.1 s.');
            lines.push(`TIM ${pad3(addrIndex(c.a(o.tag)))} #${Math.min(9999, Math.max(1, sv))}`);
            break;
          }
          case 'math': {
            const d = c.a(o.out);
            if (o.op === 'MOV') lines.push(`MOV(021) ${word(o.a)} ${d}`);
            else if (o.op === 'INC') lines.push(`++(590) ${d}`);
            else if (o.op === 'DEC') lines.push(`--(592) ${d}`);
            else {
              const code = { ADD: '+(400)', SUB: '-(410)', MUL: '*(420)', DIV: '/(430)' }[o.op];
              lines.push(`${code} ${word(o.a)} ${word(o.b)} ${d}`);
              if (o.op === 'MUL' || o.op === 'DIV') c.warn('Pada Omron, * dan / menulis hasil 2 word (D dan D+1). Pastikan D+1 tidak dipakai.', 'On Omron, * and / write a 2-word result (D and D+1). Make sure D+1 is free.');
            }
            break;
          }
        }
      }
      rungs.push({ comment, lines });
    }
    for (const o of r.outputs) {
      if (o.kind !== 'counter') continue;
      if (o.type === 'CTD') c.warn('Counter CTD diexport sebagai CNT (counter turun bawaan Omron).', 'CTD counter exported as CNT (Omron native down-counter).');
      rungs.push({ comment, lines: [...logic, o.reset ? `LD ${c.a(o.reset)}` : 'LD P_Off', `CNT ${pad3(addrIndex(c.a(o.tag)))} #${Math.min(9999, o.preset)}`] });
    }
  });
  return rungs;
}

const cxtType = (k: string) => (k === 'word' ? 'INT' : 'BOOL');
const cxtStr = (s: string) => s.replace(/"/g, "'").replace(/[\r\n]+/g, ' ');
const cxtField = (s: string) => s.replace(/[,;\r\n]+/g, ' ').trim();

/** CX-Programmer text project (.cxt), structure as written by CX-Programmer 9.x for a CP1E-NA. */
export function buildCxt(p: Project, c: Ctx, rungs: OmronRung[]): string {
  let bid = 0;
  const block = (lines: string[]) => {
    const id = ++bid;
    return [`$?St$Bk?_#[${id}]`, ...lines, `$?St$Bk?_#[${id}]`];
  };
  const list = (rows: string[], indent: string) => {
    const id = ++bid;
    return [`${indent}BEGIN_LIST_$#[${id}]`, ...rows.map((r) => `${indent} ${r}`), `END_LIST_$#[${id}];`];
  };
  const names = new Set<string>();
  const sym = (n: string) => {
    let s = n.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'TAG';
    if (/^\d/.test(s)) s = '_' + s;
    let o = s, k = 2;
    while (names.has(o.toUpperCase())) o = `${s}_${k++}`;
    names.add(o.toUpperCase());
    return o;
  };
  const vars = p.tags.map((t) => `${sym(t.name)},${c.a(t.id)},${cxtType(t.kind)},,${cxtField(t.comment ?? '')};`);
  const now = new Date();
  const stamp = `${now.getDate()} ${now.getMonth() + 1} ${now.getFullYear()} ${now.getHours()} ${now.getMinutes()} ${now.getSeconds()}`;
  const name = cxtStr(p.name) || 'LadderCircus';

  const rung = (r: OmronRung, i: number) => [
    `      R[${i}]:=`,
    '      BEGIN',
    `       Com:="${cxtStr(r.comment)}";`,
    '       Flags:="1,0";',
    '       FBversion:="";',
    ...(r.lines.length ? ['       SL:=', ...block(["'  R0", ...r.lines])] : ['       SL:="";']),
    '       AtchCmts:=',
    '       BEGIN',
    '        CC:=0;',
    '       END;',
    '      END;',
  ];
  const section = (idx: number, secName: string, rs: OmronRung[]) => [
    `    Sec[${idx}]:=`,
    '    BEGIN',
    '     IEC1131Type:=11;',
    '     CompileInline:=0;',
    '     SecType:=0;',
    `     SecName:="${secName}";`,
    '     ProgramData:=',
    '     BEGIN',
    `      RC:=${rs.length};`,
    ...rs.flatMap(rung),
    '     END;',
    '    END;',
  ];

  const out = [
    'CXProgVer:="1.5";',
    'WrittenByCXPVersion:="9.73";',
    'FileType:=1;',
    `Created:="${stamp}";`,
    `Modified:="${stamp}";`,
    `Name:="${name}";`,
    'Core:=', 'BEGIN', ' CDMPath:="";', 'END;',
    'ResourceCount:=1;',
    'Resource[0]:=', 'BEGIN',
    ' Name:="NewResource1";',
    ' FBMemory:=', ' BEGIN', '  BR[0]:=",0";', '  BR[1]:=",0";', '  BR[3]:=",0";', '  BR[4]:=",0";', '  NumRegisters:=5;', ' END;',
    ' SFCMemory:=', ' BEGIN', '  BR[0]:=",-1";', '  BR[1]:=",-1";', '  NumRegisters:=2;', ' END;',
    ' PLC:=', ' BEGIN',
    '  Name:="NewPLC1";',
    '  Config:="[DEV]DEV:CP1E;CLOCK:TRUE;CPU:NA;GATE:FALSE;REMOTE:FALSE;UM:UM,0,18432,WORD,RW,1,RAM;[DRVR]PORT:OMR0;[NET]FRAME:1004;NET:SYNCUSB;TMO:2000;[PROJECT]HANDLE:3;KEY:!D0001;";',
    '  ProgramCheckOptions:=', '  BEGIN',
    '   CheckLevel:=0;', '   DuplicatedOutputBit:=true;', '   DuplicatedOutputWord:=true;', '   DuplicatedTIMCNT:=true;', '   BlockProgram:=false;',
    '   Subroutine:=true;', '   JMPJME:=true;', '   FORNEXT:=true;', '   STEPSNXT:=true;', '   ILILC:=true;', '   IFIEND:=true;', '   LOOPLEND:=true;',
    '   Stack:=true;', '   FALFALS:=true;', '   Marks:=true;', '   NoFuncCheck:=false;', '   Writetoarray:=false;', '   FORNEXT2:=false;',
    '  END;', ' END;',
    ' GlobalVariables:=', ' BEGIN',
    '  VariableList:=', ...list(vars, '  '),
    `  VariableCount:=${vars.length};`,
    '  VariableMultiCommentList:=', ...list([], '  '),
    '  VariableMultiCommentCount:=0;', '  VariableMultiCommentTypeCount:=16;',
    '  VariablePredefinedMultiCommentList:=', ...list([], '  '),
    '  VariablePredefinedMultiCommentCount:=0;',
    '  POUInstances:=', '  BEGIN', '   NumInstances:=0;', '  END;',
    ' END;',
    ' FunctionBlocks:=', ' BEGIN', ' END;',
    ' Programs:=', ' BEGIN',
    '  Program[0]:=', '  BEGIN',
    '   CompileInline:=0;', '   Name:="NewProgram1";', '   FileType:=2;', `   Created:="${stamp}";`, `   Modified:="${stamp}";`,
    '   Protection:=', '   BEGIN', '    Enabled:=0;', '   END;',
    '   LocalVariables:=', '   BEGIN',
    '    VariableList:=', ...list([], '    '), '    VariableCount:=0;',
    '    VariableMultiCommentList:=', ...list([], '    '), '    VariableMultiCommentCount:=0;', '    VariableMultiCommentTypeCount:=16;',
    '    POUInstances:=', '    BEGIN', '     NumInstances:=0;', '    END;',
    '   END;',
    '   TaskID:=256;', '   OpStart:=1;',
    '   Sections:=', '   BEGIN', '    SC:=2;',
    ...section(0, 'Section1', rungs.length ? rungs : [{ comment: '', lines: [] }]),
    ...section(1, 'END', [{ comment: '', lines: ['END(001)'] }, { comment: '', lines: [] }]),
    '   END;', '  END;', ' END;', 'END;', '',
  ];
  // CX-Programmer writes UTF-8 with BOM and CRLF line endings (as found inside a real .cxp).
  return '\ufeff' + out.join('\r\n');
}

export const omronTarget: ExportTarget = {
  id: 'omron-cxp',
  brand: 'omron',
  software: 'CX-Programmer',
  format: { id: 'File proyek .cxp + .cxt (langsung dibuka)', en: 'Project file .cxp + .cxt (opens directly)' },
  verified: false,
  howTo: [
    { id: 'Di CX-Programmer: File → Open, lalu pilih file .cxp (atau .cxt). Tipe PLC default CP1E-NA.', en: 'In CX-Programmer: File → Open, pick the .cxp (or .cxt) file. Default PLC type is CP1E-NA.' },
    { id: 'Jika CPU-mu berbeda (CP1E-N/E, CP1L, CP1H, CP2E): klik kanan PLC di pohon proyek → Change, lalu pilih tipe CPU.', en: 'If your CPU differs (CP1E-N/E, CP1L, CP1H, CP2E): right-click the PLC in the project tree → Change and choose the CPU type.' },
    { id: 'Tekan Compile (Ctrl+F7). Nama tag dan komentar sudah ada di tabel simbol global.', en: 'Press Compile (Ctrl+F7). Tag names and comments are already in the global symbol table.' },
    { id: 'Alternatif: salin isi file mnemonic .txt ke tampilan Mnemonic (Alt+3).', en: 'Alternative: paste the mnemonic .txt into the Mnemonics view (Alt+3).' },
  ],
  run(p, lang): ExportResult {
    const c = new Ctx(p, 'omron', lang);
    const rungs = omronProgram(p, c);
    const cxt = buildCxt(p, c, rungs);
    const cxp = implodeLiteral(new TextEncoder().encode(cxt));
    const il = [...rungs.flatMap((r) => r.lines), 'END(001)'].join('\r\n');
    const sym = ['Name,Data Type,Address,Comment']
      .concat(p.tags.map((t) => [t.name, cxtType(t.kind), c.a(t.id), t.comment ?? ''].map(csvCell).join(',')))
      .join('\r\n');
    const ins = p.tags.filter((t) => t.kind === 'input').map((t) => c.a(t.id));
    const outs = p.tags.filter((t) => t.kind === 'output').map((t) => c.a(t.id));
    if (ins.some((a) => !/^0\.(0\d|1[01])$/.test(a)) || outs.some((a) => !/^100\.0[0-7]$/.test(a))) {
      c.warn('I/O melebihi CP1E-NA20 (12 input, 8 output). Setelah dibuka, ganti tipe PLC ke model 30/40/60 I/O (klik kanan PLC → Change).', 'I/O exceeds a CP1E-NA20 (12 inputs, 8 outputs). After opening, change the PLC to a 30/40/60-point model (right-click the PLC → Change).');
    }
    const base = slug(p.name);
    return {
      files: [
        { name: `${base}.cxp`, mime: 'application/octet-stream', content: cxt, bytes: cxp },
        { name: `${base}.cxt`, mime: 'text/plain', content: cxt },
        { name: `${base}-omron.txt`, mime: 'text/plain', content: il },
        { name: `${base}-omron-symbols.csv`, mime: 'text/csv', content: sym },
      ],
      warnings: c.warnings,
    };
  },
};
