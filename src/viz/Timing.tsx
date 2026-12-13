import type { Lang } from '../i18n';
import type { Project } from '../core/types';
import type { Sample } from '../ui/useSimulation';

const WINDOW = 20_000;
const LABEL_W = 118;
const ROW = 26;
const W = 760;

/** ON/OFF of every I/O over the last 20 s of simulation time; words as small line graphs. */
export function Timing({ lang, project, history, now }: { lang: Lang; project: Project; history: Sample[]; now: number }) {
  const order: Record<string, number> = { input: 0, output: 1, memory: 2, timer: 3, counter: 4, word: 5 };
  const rows = [...project.tags].sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 24);
  const t0 = Math.max(0, now - WINDOW);
  const x = (t: number) => LABEL_W + ((t - t0) / WINDOW) * (W - LABEL_W - 8);
  const H = rows.length * ROW + 26;
  const samples = history.filter((s) => s.t >= t0 - 100);
  if (!rows.length) return <p className="muted pad">{lang === 'id' ? 'Belum ada tag.' : 'No tags yet.'}</p>;
  return (
    <svg className="timing" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={lang === 'id' ? 'Timing diagram' : 'Timing diagram'}>
      {Array.from({ length: 5 }, (_, i) => {
        const t = t0 + (i * WINDOW) / 4;
        return (
          <g key={i}>
            <line x1={x(t)} y1={4} x2={x(t)} y2={H - 18} className="tgrid" />
            <text x={x(t)} y={H - 4} className="tt" style={i === 4 ? { textAnchor: 'end' } : undefined}>{(t / 1000).toFixed(0)} s</text>
          </g>
        );
      })}
      {rows.map((tag, i) => {
        const y0 = 8 + i * ROW;
        const isWord = tag.kind === 'word';
        let path = '';
        if (samples.length) {
          if (isWord) {
            const vals = samples.map((s) => s.v[tag.id] ?? 0);
            const max = Math.max(1, tag.max ?? 0, ...vals);
            path = samples.map((s, k) => `${k ? 'L' : 'M'} ${x(s.t).toFixed(1)} ${(y0 + ROW - 6 - ((s.v[tag.id] ?? 0) / max) * (ROW - 10)).toFixed(1)}`).join(' ');
          } else {
            let prev = -1;
            for (const s of samples) {
              const v = s.v[tag.id] ?? 0;
              const yy = v ? y0 + 3 : y0 + ROW - 6;
              const xx = x(s.t).toFixed(1);
              path += prev < 0 ? `M ${xx} ${yy}` : v !== prev ? ` L ${xx} ${prev ? y0 + 3 : y0 + ROW - 6} L ${xx} ${yy}` : ` L ${xx} ${yy}`;
              prev = v;
            }
          }
        }
        const last = samples.length ? samples[samples.length - 1].v[tag.id] ?? 0 : 0;
        return (
          <g key={tag.id}>
            <line x1={LABEL_W} y1={y0 + ROW - 6} x2={W - 8} y2={y0 + ROW - 6} className="tbase" />
            <text x={8} y={y0 + ROW / 2 + 2} className={`tl k-${tag.kind}`}>{tag.name.length > 14 ? tag.name.slice(0, 13) + '…' : tag.name}</text>
            {isWord && <text x={LABEL_W - 8} y={y0 + ROW / 2 + 2} className="tv">{last}</text>}
            {path && <path d={path} className={`tline k-${tag.kind} ${isWord ? 'word' : ''}`} />}
          </g>
        );
      })}
    </svg>
  );
}
