import { initialState, readBit, scan, type SimState } from '../../core/simulator';
import type { Project } from '../../core/types';
import type { Lang } from '../../i18n';

/**
 * One behaviour check step. Inputs set in `do` persist (like a held button or a switch) until changed;
 * numbers set analog/word tags. After `wait` ms of scanning, every tag in `expect` must have that value.
 */
export interface Check {
  do?: Record<string, boolean | number | undefined>;
  wait: number;
  expect?: Record<string, boolean | number | undefined>;
  /** what this step proves, in plain words (shown in eval reports) */
  why?: string;
}

export interface DatasetEntry {
  id: string;
  /** 'template' entries come from the template library, 'handmade' ones were written for the dataset,
   *  'imported' ones are based on open-source programs or tasks (see `origin`),
   *  'synthetic' ones come from the seeded generator in ./synth (each one verified by its checks) */
  source: 'template' | 'handmade' | 'imported' | 'synthetic';
  /** where an imported entry comes from, its license, and what was changed */
  origin?: { project: string; url: string; license: string; copyright?: string; note?: string };
  /** search words in both languages, used by retrieval */
  keywords: string[];
  prompts: { id: string[]; en: string[] };
  build: (lang: Lang) => Project;
  checks: Check[];
  /** reserved for evaluation: never shown to the model as an example */
  holdout?: boolean;
  /** tag names a prompt must mention so eval can grade by name */
  ioHint?: string;
}

/** Press-and-release helper for push buttons. */
export const press = (name: string, why?: string, hold = 100): Check[] => [
  { do: { [name]: true }, wait: hold, why },
  { do: { [name]: false }, wait: 50 },
];

export interface CheckFailure { step: number; tag: string; expected: boolean | number; got: boolean | number | undefined; why?: string }

/** Run checks against a program by tag name. Returns failures (empty means the program behaves as required). */
export function runChecks(p: Project, checks: Check[]): CheckFailure[] {
  const byName = new Map(p.tags.map((t) => [t.name.toUpperCase(), t]));
  const failures: CheckFailure[] = [];
  const held: Record<string, boolean> = {};
  const words: Record<string, number> = {};
  let s: SimState = scan(p, initialState(p), 0);
  checks.forEach((c, i) => {
    for (const [n, v] of Object.entries(c.do ?? {})) {
      if (v === undefined) continue;
      const t = byName.get(n.toUpperCase());
      if (!t) { failures.push({ step: i, tag: n, expected: v, got: undefined, why: 'missing tag' }); continue; }
      if (typeof v === 'number') words[t.id] = v; else held[t.id] = v;
    }
    const apply = (st: SimState): SimState => ({ ...st, bits: { ...st.bits, ...held }, words: { ...st.words, ...words } });
    s = scan(p, apply(s), 0);
    for (let ms = 0; ms < c.wait; ms += 10) s = scan(p, apply(s), 10);
    for (const [n, v] of Object.entries(c.expect ?? {})) {
      if (v === undefined) continue;
      const t = byName.get(n.toUpperCase());
      if (!t) { failures.push({ step: i, tag: n, expected: v, got: undefined, why: 'missing tag' }); continue; }
      const got = typeof v === 'number' ? s.words[t.id] ?? 0 : readBit(s, t.id);
      if (got !== v) failures.push({ step: i, tag: n, expected: v, got, why: c.why });
    }
  });
  return failures;
}
