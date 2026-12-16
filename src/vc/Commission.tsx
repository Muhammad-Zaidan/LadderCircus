import { useMemo, useState } from 'react';
import type { Project } from '../core/types';
import type { Lang } from '../i18n';
import { commission, FAULT_TEXT, type Report } from './commission';
import { autoBind, compatible, linkOf, suggestPlant, type Coupling } from './couple';
import { reportMarkdown, VERDICT_TEXT } from './report';
import { SPECS, SPEC_BY_ID } from './specs';
import type { Fault, FaultMode, Role, Txt } from './types';

interface Props {
  lang: Lang;
  project: Project;
  coupling: Coupling | null;
  update: (fn: (p: Project) => Project) => void;
  faults: Fault[];
  onFaults: (f: Fault[]) => void;
}

const ROLE: Record<Role, Txt> = {
  sensor: { id: 'sensor → input', en: 'sensor → input' },
  actuator: { id: 'output → aktuator', en: 'output → actuator' },
  operator: { id: 'operator', en: 'operator' },
};

/** Virtual commissioning: couple a plant model, check the wiring, inject faults, run the acceptance test. */
export function Commission({ lang, project, coupling, update, faults, onFaults }: Props) {
  const L = (id: string, en: string) => (lang === 'id' ? id : en);
  const tx = (t: Txt) => t[lang];
  const [busy, setBusy] = useState<[number, number] | null>(null);
  const [report, setReport] = useState<{ r: Report; p: Project; c: Coupling } | null>(null);
  const suggestion = useMemo(() => (coupling ? null : suggestPlant(project)), [coupling, project]);
  const templateSpec = project.templateId ? SPEC_BY_ID[project.templateId] : undefined;
  const value = project.plant?.id ?? (templateSpec ? '' : 'none');

  const choose = (id: string) => {
    onFaults([]);
    setReport(null);
    update((p) => {
      if (id === '') { const { plant: _drop, ...rest } = p; return rest; }
      if (id === 'none') return { ...p, plant: { id: 'none', bind: {} } };
      return { ...p, plant: { id, bind: autoBind(p, SPEC_BY_ID[id]).bind } };
    });
  };

  const edit = (fn: (link: NonNullable<Project['plant']>) => NonNullable<Project['plant']>) => {
    if (!coupling) return;
    update((p) => ({ ...p, plant: fn(p.plant && p.plant.id === coupling.spec.id ? { ...p.plant, bind: { ...p.plant.bind } } : linkOf(coupling)) }));
  };

  const setFault = (sig: string, mode: FaultMode | '') => {
    const rest = faults.filter((f) => f.sig !== sig);
    onFaults(mode ? [...rest, { sig, mode }] : rest);
  };

  const run = async () => {
    if (!coupling) return;
    setBusy([0, 1]);
    const c = { ...coupling, faults: [] };
    // let the button repaint before the first run
    await new Promise((r) => setTimeout(r, 30));
    const r = await commission(project, c, (d, t) => setBusy([d, t]));
    setReport({ r, p: project, c });
    setBusy(null);
  };

  const download = () => {
    if (!report) return;
    const md = reportMarkdown(report.r, report.p, report.c, lang);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = `${(report.p.name || 'program').replace(/[^\w.-]+/g, '_')}-commissioning.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const spec = coupling?.spec;
  const wired = spec ? spec.signals.filter((s) => coupling!.bind[s.name]).length : 0;
  const stale = report && report.p !== project;
  const inv = new Map(spec?.invariants.map((i) => [i.id, i]) ?? []);

  return (
    <div className="vc">
      <div className="vc-head">
        <label className="vc-plant">
          <span>{L('Model pabrik', 'Plant model')}</span>
          <select value={value} onChange={(e) => choose(e.target.value)}>
            {templateSpec && <option value="">{L('Bawaan template', 'Template default')}: {tx(templateSpec.title)}</option>}
            <option value="none">{L('Tanpa model (input manual)', 'No model (manual inputs)')}</option>
            {SPECS.map((s) => <option key={s.id} value={s.id}>{tx(s.title)}</option>)}
          </select>
        </label>
        {suggestion && (
          <button type="button" className="primary sm" onClick={() => choose(suggestion.spec.id)}>
            {L('Pakai saran', 'Use suggestion')}: {tx(suggestion.spec.title)}
          </button>
        )}
      </div>

      {!spec && (
        <p className="field-h">
          {L('Pilih model pabrik supaya program diuji melawan mesin virtual: sensor digerakkan oleh fisika mesin, bukan oleh tombol. Sinyal dipetakan otomatis dari nama dan keterangan tag; periksa lalu jalankan uji.',
            'Pick a plant model to test the program against a virtual machine: the physics drives the sensors instead of buttons. Signals are wired automatically from tag names and comments; check them, then run the test.')}
        </p>
      )}

      {spec && coupling && (
        <>
          <p className="field-h">{tx(spec.summary)}</p>
          {coupling.missing.length > 0 && (
            <p className="notice amber" role="status">
              {L('Belum tersambung', 'Not wired yet')}: <strong>{coupling.missing.join(', ')}</strong>. {L('Pilih tag untuk sinyal ini di tabel di bawah.', 'Pick a tag for these signals in the table below.')}
            </p>
          )}

          <details className="vc-wiring" open={coupling.missing.length > 0}>
            <summary>{L('Wiring I/O', 'I/O wiring')} <span className="muted">({wired}/{spec.signals.length})</span></summary>
            <div className="vc-table" role="table">
              {spec.signals.map((sg) => {
                const opts = project.tags.filter((t) => compatible(sg, t));
                const id = coupling.bind[sg.name] ?? '';
                const f = faults.find((x) => x.sig === sg.name)?.mode ?? '';
                return (
                  <div key={sg.name} className={`vc-row ${!id && !sg.optional ? 'missing' : ''}`} role="row">
                    <div className="vc-sig" role="cell">
                      <span className="mono">{sg.name}</span>
                      <span className={`vc-role ${sg.role}`}>{tx(ROLE[sg.role])}</span>
                      <span className="muted">{tx(sg.say)}{sg.optional ? ` · ${L('opsional', 'optional')}` : ''}</span>
                    </div>
                    <div className="vc-bind" role="cell">
                      <select aria-label={`${sg.name} → tag`} value={id} onChange={(e) => edit((l) => {
                        const bind = { ...l.bind };
                        if (e.target.value) bind[sg.name] = e.target.value; else delete bind[sg.name];
                        return { ...l, bind };
                      })}>
                        <option value="">—</option>
                        {opts.map((t) => <option key={t.id} value={t.id}>{t.name}{t.comment ? ` · ${t.comment.slice(0, 28)}` : ''}</option>)}
                      </select>
                      {sg.role === 'sensor' && sg.kind !== 'word' && id && (
                        <label className="vc-nc" title={L('Sensor NC: sinyal terbalik (ON saat tidak aktif)', 'NC sensor: the signal is inverted (ON when inactive)')}>
                          <input type="checkbox" checked={coupling.invert.has(sg.name)} onChange={(e) => edit((l) => {
                            const inv = new Set(l.invert ?? []);
                            if (e.target.checked) inv.add(sg.name); else inv.delete(sg.name);
                            return { ...l, invert: [...inv] };
                          })} /> NC
                        </label>
                      )}
                      {sg.kind === 'word' && id && (
                        <label className="vc-range" title={L('Nilai teknik pada skala penuh tag', 'Engineering value at the tag full scale')}>
                          <span>{L('skala penuh', 'full scale')}</span>
                          <input type="number" min={1} value={coupling.range[sg.name] ?? sg.range ?? ''} onChange={(e) => {
                            const v = Number(e.target.value);
                            if (v > 0) edit((l) => ({ ...l, range: { ...l.range, [sg.name]: v } }));
                          }} />
                          <span>{sg.unit}</span>
                        </label>
                      )}
                      {id && sg.role !== 'operator' && (
                        <select className={`vc-fault ${f ? 'on' : ''}`} aria-label={`${sg.name}: ${L('gangguan', 'fault')}`} value={f} onChange={(e) => setFault(sg.name, e.target.value as FaultMode | '')}>
                          <option value="">{L('normal', 'healthy')}</option>
                          {(sg.role === 'sensor' ? (['stuck0', 'stuck1'] as const) : (['dead'] as const)).map((m) => <option key={m} value={m}>{tx(FAULT_TEXT[m])}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="field-h">{L('Kolom gangguan menyuntikkan kerusakan ke simulasi yang sedang berjalan, seperti kabel putus atau kontaktor macet.', 'The fault column injects a failure into the running simulation, like a broken wire or a stuck contactor.')}</p>
          </details>

          {faults.length > 0 && (
            <p className="notice amber" role="status">
              {L('Gangguan aktif', 'Active faults')}: {faults.map((f) => `${f.sig} (${tx(FAULT_TEXT[f.mode])})`).join(', ')}{' '}
              <button type="button" className="ghost sm" onClick={() => onFaults([])}>{L('Pulihkan semua', 'Clear all')}</button>
            </p>
          )}

          <div className="vc-run">
            <button type="button" className="primary" disabled={!!busy || coupling.missing.length > 0} onClick={run}>
              {busy ? `${L('Menguji', 'Testing')} ${busy[0]}/${busy[1]}…` : L('Jalankan uji commissioning', 'Run commissioning test')}
            </button>
            <span className="field-h">
              {L(`Uji penerimaan ${(spec.durMs / 1000).toFixed(0)} detik waktu simulasi, lalu diulang dengan satu gangguan per sinyal.`,
                `A ${(spec.durMs / 1000).toFixed(0)}-second acceptance test in simulated time, then repeated with one fault per signal.`)}
            </span>
          </div>

          {report && (
            <section className="vc-report" aria-live="polite">
              {stale && <p className="notice amber">{L('Program atau wiring berubah sejak uji ini. Jalankan lagi untuk hasil terbaru.', 'The program or wiring changed since this test. Run it again for current results.')}</p>}
              <div className={`vc-verdict ${report.r.base.pass ? 'pass' : report.r.base.safe ? 'warn' : 'fail'}`}>
                <strong>{report.r.base.pass ? L('LULUS', 'PASS') : report.r.base.safe ? L('BELUM LULUS', 'NOT YET') : L('TIDAK AMAN', 'UNSAFE')}</strong>
                <span>{L('Ketahanan gangguan', 'Fault tolerance')}: {report.r.robust.safe}/{report.r.robust.total} {L('tetap aman', 'stay safe')}</span>
              </div>

              <h4>{L('Uji penerimaan', 'Acceptance test')}</h4>
              <ul className="vc-checks">
                {report.r.base.checks.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'bad'}><span aria-hidden>{c.ok ? '✓' : '✗'}</span> {tx(c.say)}{c.detail && <span className="muted mono"> {c.detail}</span>}</li>)}
                {report.r.base.violations.map((v, i) => {
                  const d = report.c.spec.invariants.find((x) => x.id === v.inv)!;
                  return (
                    <li key={`v${i}`} className="bad">
                      <span aria-hidden>⚠</span> <strong>{tx(d.say)}</strong> <span className="muted mono">@ {(v.t / 1000).toFixed(1)} s</span>
                      <div className="vc-fix">{tx(d.fix)}</div>
                    </li>
                  );
                })}
              </ul>

              <div className="vc-kpis">
                {report.r.base.kpis.map((k, i) => <div key={i}><span className="muted">{tx(k.say)}</span><strong className="mono">{k.value}</strong></div>)}
              </div>

              {report.r.faults.length > 0 && (
                <>
                  <h4>{L('Matriks gangguan', 'Fault matrix')}</h4>
                  <ul className="vc-faults">
                    {report.r.faults.map((f, i) => {
                      const v = f.run.violations[0];
                      return (
                        <li key={i} className={f.verdict}>
                          <span className="mono">{f.fault.sig}</span>
                          <span>{tx(FAULT_TEXT[f.fault.mode])}</span>
                          <span className={`vc-chip ${f.verdict}`}>{tx(VERDICT_TEXT[f.verdict])}</span>
                          {v && f.verdict === 'unsafe' && <span className="vc-fix">{tx(inv.get(v.inv)?.say ?? { id: v.inv, en: v.inv })}: {tx(inv.get(v.inv)?.fix ?? { id: '', en: '' })}</span>}
                          <button type="button" className="ghost sm" onClick={() => onFaults([f.fault])}>{L('Coba di simulasi', 'Try it live')}</button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <div className="vc-run">
                <button type="button" className="ghost sm" onClick={download}>{L('Unduh laporan (.md)', 'Download report (.md)')}</button>
                <span className="field-h">{L('Uji virtual menemukan kesalahan logika lebih awal, tetapi tidak menggantikan uji di mesin nyata dan penilaian keselamatan.', 'Virtual testing finds logic errors early; it does not replace testing on the real machine or a safety assessment.')}</span>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
