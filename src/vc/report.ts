import type { Project } from '../core/types';
import type { Lang } from '../i18n';
import { FAULT_TEXT, type Report, type Verdict } from './commission';
import type { Coupling } from './couple';
import type { Txt } from './types';

export const VERDICT_TEXT: Record<Verdict, Txt> = {
  ok: { id: 'Aman, proses tetap normal', en: 'Safe, process unaffected' },
  degraded: { id: 'Aman, proses terhenti/terganggu', en: 'Safe, process stopped or degraded' },
  unsafe: { id: 'TIDAK AMAN', en: 'UNSAFE' },
};

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Commissioning report as Markdown, to hand over or keep with the project. */
export function reportMarkdown(r: Report, p: Project, c: Coupling, lang: Lang, date = new Date()): string {
  const L = (t: Txt) => t[lang];
  const id = lang === 'id';
  const tag = (sig: string) => p.tags.find((t) => t.id === c.bind[sig])?.name ?? '—';
  const inv = new Map(c.spec.invariants.map((i) => [i.id, i]));
  const out: string[] = [];
  out.push(`# ${id ? 'Laporan uji commissioning virtual' : 'Virtual commissioning report'}: ${p.name}`, '');
  out.push(`- ${id ? 'Model pabrik' : 'Plant model'}: ${L(c.spec.title)}`);
  out.push(`- ${id ? 'Tanggal' : 'Date'}: ${date.toISOString().slice(0, 16).replace('T', ' ')}`);
  out.push(`- ${id ? 'Durasi uji' : 'Test length'}: ${s(r.base.durMs)} ${id ? 'waktu simulasi' : 'simulated time'}`);
  out.push(`- ${id ? 'Hasil' : 'Result'}: **${r.base.pass ? (id ? 'LULUS' : 'PASS') : (id ? 'GAGAL' : 'FAIL')}**`);
  out.push(`- ${id ? 'Ketahanan gangguan' : 'Fault tolerance'}: ${r.robust.safe}/${r.robust.total} ${id ? 'gangguan tetap aman' : 'faults stay safe'}`, '');

  out.push(`## ${id ? 'Wiring I/O' : 'I/O wiring'}`, '', `| ${id ? 'Sinyal' : 'Signal'} | ${id ? 'Peran' : 'Role'} | Tag | ${id ? 'Keterangan' : 'Description'} |`, '|---|---|---|---|');
  for (const sg of c.spec.signals) out.push(`| ${sg.name} | ${sg.role} | ${tag(sg.name)}${c.invert.has(sg.name) ? ' (NC)' : ''} | ${L(sg.say)} |`);
  out.push('');

  out.push(`## ${id ? 'Uji penerimaan' : 'Acceptance test'}`, '');
  for (const st of r.base.played) out.push(`- ${s(st.at)}: ${st.say ? L(st.say) : st.sig} (${tag(st.sig)})`);
  out.push('');
  for (const ck of r.base.checks) out.push(`- ${ck.ok ? '✅' : '❌'} ${L(ck.say)}${ck.detail ? ` (${ck.detail})` : ''}`);
  if (r.base.violations.length) {
    out.push('', `### ${id ? 'Pelanggaran' : 'Violations'}`, '');
    for (const v of r.base.violations) {
      const i = inv.get(v.inv)!;
      out.push(`- **${L(i.say)}** (${i.severity}) ${id ? 'pada' : 'at'} ${s(v.t)}, ${s(v.ms)}. ${L(i.fix)}`);
    }
  }
  out.push('', `### KPI`, '');
  for (const k of r.base.kpis) out.push(`- ${L(k.say)}: ${k.value}`);

  out.push('', `## ${id ? 'Matriks gangguan' : 'Fault matrix'}`, '', `| ${id ? 'Sinyal' : 'Signal'} | Tag | ${id ? 'Gangguan' : 'Fault'} | ${id ? 'Hasil' : 'Outcome'} | ${id ? 'Pelanggaran pertama' : 'First violation'} |`, '|---|---|---|---|---|');
  for (const f of r.faults) {
    const v = f.run.violations[0];
    out.push(`| ${f.fault.sig} | ${tag(f.fault.sig)} | ${L(FAULT_TEXT[f.fault.mode])} | ${L(VERDICT_TEXT[f.verdict])} | ${v ? `${L(inv.get(v.inv)!.say)} @ ${s(v.t)}` : '—'} |`);
  }
  out.push('', id
    ? '_Dibuat oleh LadderCircus. Uji virtual membantu menemukan kesalahan logika sebelum commissioning, tetapi tidak menggantikan uji di mesin nyata dan penilaian keselamatan._'
    : '_Made with LadderCircus. Virtual testing finds logic errors before commissioning; it does not replace testing on the real machine or a safety assessment._');
  return out.join('\n');
}
