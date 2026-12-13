import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../i18n';
import type { Project, Rung } from '../core/types';
import type { SimEvent } from '../ui/useSimulation';
import { SCENARIOS } from './scenarios';

interface Props {
  lang: Lang;
  project: Project;
  events: SimEvent[];
  now: number;
  onInput: (tagId: string, v: boolean) => void;
  onFocusRung: (id: string | null) => void;
}

function outputsText(lang: Lang, p: Project, r: Rung, on: boolean): string {
  const name = (id: string) => p.tags.find((t) => t.id === id)?.name ?? '?';
  const L = (id: string, en: string) => (lang === 'id' ? id : en);
  return r.outputs.map((o) => {
    switch (o.kind) {
      case 'coil':
        if (o.mode === 'out') return `${name(o.tag)} ${on ? 'ON' : 'OFF'}`;
        return on ? `${name(o.tag)} ${o.mode === 'set' ? L('di-set (tetap ON)', 'set (stays ON)') : L('di-reset', 'reset')}` : '';
      case 'timer': return on ? L(`timer ${name(o.tag)} mulai ${o.presetMs / 1000} s`, `timer ${name(o.tag)} starts ${o.presetMs / 1000} s`) : L(`timer ${name(o.tag)} berhenti`, `timer ${name(o.tag)} stops`);
      case 'counter': return on ? L(`${name(o.tag)} +1`, `${name(o.tag)} +1`) : '';
      case 'math': return on ? `${o.op} ${name(o.out)}` : '';
    }
  }).filter(Boolean).join(', ');
}

export function Story({ lang, project, events, now, onInput, onFocusRung }: Props) {
  const L = (id: string, en: string) => (lang === 'id' ? id : en);
  const steps = project.templateId ? SCENARIOS[project.templateId] : undefined;
  const [playing, setPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const [caption, setCaption] = useState<string | null>(null);
  const due = useRef(0);
  const byName = new Map(project.tags.map((t) => [t.name, t.id]));

  // run the scenario on simulation time
  useEffect(() => {
    if (!playing || !steps) return;
    if (idx >= steps.length) { setPlaying(false); return; }
    if (now >= due.current) {
      const st = steps[idx];
      for (const [n, v] of Object.entries(st.set ?? {})) { const id = byName.get(n); if (id) onInput(id, v); }
      setCaption(st.say[lang]);
      const next = steps[idx + 1];
      due.current = now + (next?.wait ?? 0);
      setIdx(idx + 1);
    }
  }, [now, playing, idx, steps, lang]);

  const start = () => {
    setIdx(0);
    due.current = now + (steps?.[0]?.wait ?? 0);
    setCaption(null);
    setPlaying(true);
  };

  const rungOf = (id: string) => project.rungs.findIndex((r) => r.id === id);
  const latestOn = [...events].reverse().find((e) => e.kind === 'rung-on');
  const focus = latestOn ? project.rungs[rungOf(latestOn.id)] : undefined;
  useEffect(() => { onFocusRung(focus?.id ?? null); }, [focus?.id]);

  const recent = [...events].reverse().slice(0, 14);
  return (
    <div className="story">
      <div className="story-top">
        {steps && (
          <button type="button" className={playing ? 'ghost' : 'primary'} onClick={() => (playing ? setPlaying(false) : start())}>
            {playing ? L('Hentikan skenario', 'Stop scenario') : L('▶ Putar skenario', '▶ Play scenario')}
          </button>
        )}
        {caption && <p className="caption" aria-live="polite">{caption}</p>}
        {!steps && <p className="field-h">{L('Jalankan input di panel simulasi; setiap perubahan dijelaskan di sini.', 'Operate the inputs in the simulation panel; every change is explained here.')}</p>}
      </div>
      {focus && (
        <div className="now-card">
          <span className="rn">{rungOf(focus.id) + 1}</span>
          <div>
            <strong>{focus.title || `${L('Rung', 'Rung')} ${rungOf(focus.id) + 1}`}</strong>
            {focus.comment && <p>{focus.comment}</p>}
          </div>
        </div>
      )}
      <ol className="events" aria-label={L('Kejadian', 'Events')}>
        {recent.map((e, i) => {
          const time = `${(e.t / 1000).toFixed(1)} s`;
          if (e.kind === 'input') {
            const t = project.tags.find((x) => x.id === e.id);
            const pb = (t?.device ?? 'pushbutton') === 'pushbutton';
            return <li key={i}><span className="et">{time}</span><span className="ev in">{t?.name} {pb ? (e.value ? L('ditekan', 'pressed') : L('dilepas', 'released')) : e.value ? 'ON' : 'OFF'}</span></li>;
          }
          const r = project.rungs[rungOf(e.id)];
          if (!r) return null;
          const txt = outputsText(lang, project, r, e.kind === 'rung-on');
          return (
            <li key={i}>
              <span className="et">{time}</span>
              <button type="button" className="ev linklike" onClick={() => onFocusRung(r.id)}>
                {L('Rung', 'Rung')} {rungOf(e.id) + 1} {e.kind === 'rung-on' ? L('aktif', 'on') : L('padam', 'off')}{txt ? ` → ${txt}` : ''}
              </button>
            </li>
          );
        })}
        {recent.length === 0 && <li className="field-h empty">{L('Belum ada kejadian. Tekan tombol input atau putar skenario.', 'Nothing has happened yet. Press an input or play the scenario.')}</li>}
      </ol>
    </div>
  );
}
