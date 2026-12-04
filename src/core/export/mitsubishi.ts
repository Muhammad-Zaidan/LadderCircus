import type { BrandId, Leaf, Operand, Project } from '../types';
import { Ctx, rootNode, slug, stackIL, type ExportResult, type ExportTarget } from './common';

function operand(c: Ctx, o: Operand | undefined): string {
  if (!o) return 'K0';
  if ('value' in o) return `K${o.value}`;
  return c.a(o.tag); // T/C as word = current value
}

function leaf(c: Ctx, pos: 'LD' | 'AND' | 'OR', el: Leaf): string {
  if (el.kind === 'compare') return `${pos}${el.op} ${operand(c, el.a)} ${operand(c, el.b)}`;
  const a = c.a(el.tag);
  const base = pos === 'AND' ? 'AND' : pos;
  switch (el.type) {
    case 'NO': return `${base} ${a}`;
    case 'NC': return `${pos === 'LD' ? 'LDI' : pos === 'AND' ? 'ANI' : 'ORI'} ${a}`;
    case 'P': return `${base}P ${a}`;
    case 'N': return `${base}F ${a}`;
  }
}

/** Instruction list as [instruction, device...] rows. */
export function mitsubishiIL(p: Project, c: Ctx, brand: BrandId): string[][] {
  const rows: string[][] = [];
  const always = brand === 'fx5' ? 'SM400' : 'M8000';
  const split = (s: string) => s.split(' ');
  for (const r of p.rungs) {
    const root = rootNode(r.logic);
    const logic = root ? stackIL(root, (pos, el) => leaf(c, pos, el), 'ANB', 'ORB') : [`LD ${always}`];
    rows.push(...logic.map(split));
    for (const o of r.outputs) {
      switch (o.kind) {
        case 'coil':
          rows.push([o.mode === 'out' ? 'OUT' : o.mode === 'set' ? 'SET' : 'RST', c.a(o.tag)]);
          break;
        case 'timer': {
          if (o.type !== 'TON') c.warn(`Timer ${o.type} tidak tersedia sebagai instruksi dasar FX; diexport sebagai timer on-delay. Periksa ulang logikanya.`, `${o.type} is not a basic FX instruction; exported as an on-delay timer. Review the logic.`);
          rows.push(['OUT', c.a(o.tag), `K${Math.max(1, Math.round(o.presetMs / 100))}`]);
          break;
        }
        case 'counter':
          if (o.type === 'CTD') c.warn('Counter turun diexport sebagai counter naik FX (C0–C199). Periksa logikanya.', 'Down-counter exported as an FX up-counter (C0–C199). Review the logic.');
          rows.push(['OUT', c.a(o.tag), `K${o.preset}`]);
          break;
        case 'math': {
          const d = c.a(o.out);
          if (o.op === 'MOV') rows.push(['MOV', operand(c, o.a), d]);
          else if (o.op === 'INC' || o.op === 'DEC') rows.push([o.op, d]);
          else rows.push([o.op, operand(c, o.a), operand(c, o.b), d]);
          if (o.op === 'MUL') c.warn('MUL menulis hasil 32-bit (D dan D+1).', 'MUL writes a 32-bit result (D and D+1).');
          if (o.op === 'DIV') c.warn('DIV menulis hasil bagi di D dan sisa di D+1.', 'DIV writes the quotient to D and the remainder to D+1.');
          break;
        }
      }
    }
    // Counter reset is a separate rung on Mitsubishi.
    for (const o of r.outputs) {
      if (o.kind === 'counter' && o.reset) {
        rows.push(['LD', c.a(o.reset)], ['RST', c.a(o.tag)]);
      }
    }
  }
  rows.push(['END']);
  return rows;
}

/** Rough step size per instruction (GX recomputes steps on Convert; ours only keep the column plausible). */
function steps(row: string[]): number {
  const [ins, a] = row;
  if (ins === 'OUT' && (a?.startsWith('T') || a?.startsWith('C'))) return 3;
  if (/^(LD|AND|OR)(=|<>|>=|<=|>|<)$/.test(ins)) return 5;
  if (ins === 'MOV') return 5;
  if (/^(ADD|SUB|MUL|DIV)$/.test(ins)) return 7;
  if (ins === 'INC' || ins === 'DEC') return 3;
  if ((ins === 'SET' || ins === 'RST' || ins === 'OUT') && a?.startsWith('M') && parseInt(a.slice(1), 10) >= 1536) return 2;
  return 1;
}

/** UTF-16LE with BOM, as GX Works writes and reads its CSV files. */
export function utf16le(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff; out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); out[2 + i * 2] = c & 0xff; out[3 + i * 2] = c >> 8; }
  return out;
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Program CSV in the "Read from CSV file"/"Import file" layout used by GX Works2 and GX Works3. */
export function gxProgramCsv(name: string, brand: 'fx3' | 'fx5', rows: string[][]): string {
  const out: string[][] = [
    [name],
    ['PLC Information:', brand === 'fx3' ? 'FXCPU FX3U/FX3UC' : 'FX5CPU FX5U'],
    ['Step No.', 'Line Statement', 'Instruction', 'I/O(Device)', 'Blank', 'PI Statement', 'Note'],
  ];
  let step = 0;
  for (const r of rows) {
    const [ins, ...devs] = r;
    out.push([String(step), '', ins, devs[0] ?? '', '', '', '']);
    for (const d of devs.slice(1)) out.push(['', '', '', d, '', '', '']);
    step += steps(r);
  }
  return out.map((cols) => cols.map(q).join('\t')).join('\r\n') + '\r\n';
}

function makeTarget(brand: 'fx3' | 'fx5'): ExportTarget {
  const sw = brand === 'fx3' ? 'GX Works2' : 'GX Works3';
  return {
    id: brand === 'fx3' ? 'gx2' : 'gx3',
    brand,
    software: sw,
    format: { id: 'CSV program resmi GX Works + komentar device', en: 'Official GX Works program CSV + device comments' },
    verified: false,
    howTo: brand === 'fx3'
      ? [
          { id: 'Buat proyek baru di GX Works2 (Simple Project), seri FXCPU, tipe FX3U/FX3UC, bahasa Ladder.', en: 'Create a new GX Works2 project (Simple Project), FXCPU series, FX3U/FX3UC, Ladder language.' },
          { id: 'Buka program MAIN, lalu pilih Edit → Read from CSV File dan pilih file -gxw2.csv.', en: 'Open program MAIN, choose Edit → Read from CSV File and pick the -gxw2.csv file.' },
          { id: 'Tekan Convert (F4). Ladder terbentuk dari daftar instruksi.', en: 'Press Convert (F4). The ladder is rebuilt from the instruction list.' },
          { id: 'Opsional: komentar device ada di file -comments.csv (salin ke Device Comment).', en: 'Optional: device comments are in the -comments.csv file (copy into Device Comment).' },
          { id: 'GX Works2 tidak bisa dibuat file proyeknya dari luar software. Impor CSV ini adalah jalur resmi Mitsubishi.', en: 'GX Works2 project files cannot be created outside the software; this CSV import is the official Mitsubishi route.' },
        ]
      : [
          { id: 'Buat proyek baru di GX Works3, seri FX5CPU, tipe FX5U, bahasa Ladder.', en: 'Create a new GX Works3 project, FX5CPU series, FX5U, Ladder language.' },
          { id: 'Buka program MAIN, taruh kursor di dalam program (jangan di baris END), lalu pilih Edit → Import File dan pilih file -gxw3.csv.', en: 'Open program MAIN, put the cursor inside the program (not on END), then Edit → Import File and pick the -gxw3.csv file.' },
          { id: 'Tekan Convert All (Shift+Alt+F4).', en: 'Press Convert All (Shift+Alt+F4).' },
          { id: 'Komentar device: buka Device Comment → Import, pilih -comments.csv. Jika muncul error "comment title", ganti teks baris ke-2 kolom ke-2 dengan judul komentar di proyekmu.', en: 'Device comments: open Device Comment → Import and pick -comments.csv. If it reports a missing comment title, change row 2, column 2 to your project\'s comment title.' },
        ],
    run(p, lang): ExportResult {
      const c = new Ctx(p, brand, lang);
      const rows = mitsubishiIL(p, c, brand);
      const txt = rows.map((r) => r.join(' ')).join('\r\n');
      const csv = gxProgramCsv('MAIN', brand, rows);
      // Device comments: same encoding; GX Works3 expects LF and a comment title that exists in the project.
      const comments = [['MAIN'], ['Device Name', 'English'], ...p.tags.map((t) => [c.a(t.id), `${t.name}${t.comment ? ' - ' + t.comment : ''}`.slice(0, 32)])]
        .map((cols) => cols.map(q).join('\t')).join('\n') + '\n';
      const base = `${slug(p.name)}-${brand === 'fx3' ? 'gxw2' : 'gxw3'}`;
      return {
        files: [
          { name: `${base}.csv`, mime: 'text/csv', content: csv, bytes: utf16le(csv) },
          { name: `${slug(p.name)}-${brand}.txt`, mime: 'text/plain', content: txt },
          { name: `${slug(p.name)}-${brand}-comments.csv`, mime: 'text/csv', content: comments, bytes: utf16le(comments) },
        ],
        warnings: c.warnings,
      };
    },
  };
}

export const gx2Target = makeTarget('fx3');
export const gx3Target = makeTarget('fx5');
