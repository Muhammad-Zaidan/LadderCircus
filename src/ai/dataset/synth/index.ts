import type { Lang } from '../../../i18n';
import type { Project } from '../../../core/types';
import type { DatasetEntry } from '../types';
import { FAMILIES, type Synth } from './families';
import { Rng } from './rng';

/* Thousands of verified examples: every family × random parameters × phrasing styles, plus programs that
   combine two machines in one PLC (the way real panels usually look). Generation is seeded, so the same
   entries come out on every run and in the browser. */

const COMBOS = 700;
/** every Nth single-machine entry is held out for evaluation */
const HOLDOUT_EVERY = 60;

function ioHint(build: (lang: Lang) => Project): string {
  const p = build('en');
  return p.tags.filter((t) => t.kind === 'input' || t.kind === 'output' || (t.kind === 'word' && t.device === 'analog'))
    .map((t) => `${t.name} (${(t.comment ?? '').replace(/,.*$/, '')})`).join(', ');
}

function entry(s: Synth, id: string, holdout: boolean): DatasetEntry {
  const e: DatasetEntry = { id, source: 'synthetic', keywords: s.keywords, prompts: s.prompts, build: s.build, checks: s.checks };
  if (holdout) {
    e.holdout = true;
    let hint: string | undefined;
    Object.defineProperty(e, 'ioHint', { enumerable: true, get: () => (hint ??= ioHint(s.build)) });
  }
  return e;
}

const endSentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function combine(a: Synth, b: Synth, r: Rng): Synth {
  const join = (lang: Lang, i: number) => {
    const pa = a.prompts[lang], pb = b.prompts[lang];
    if (!pa.length || !pb.length) return '';
    const con = lang === 'id' ? r.pick(['Selain itu, ', 'Di PLC yang sama, ', 'Tambahkan juga: ', 'Lalu ', 'Program kedua: ']) : r.pick(['Also, ', 'In the same PLC, ', 'Additionally: ', 'Second part: ']);
    return `${endSentence(pa[i % pa.length])} ${con}${lowerFirst(pb[i % pb.length])}`;
  };
  const prompts = { id: [join('id', 0), join('id', 1)].filter((x, i, xs) => x && xs.indexOf(x) === i), en: [join('en', 0)].filter(Boolean) };
  return {
    family: `${a.family}+${b.family}`, stem: `${a.stem}+${b.stem}`, key: `${a.key}|${b.key}`,
    keywords: [...new Set([...a.keywords, ...b.keywords])], prompts,
    build: (lang) => {
      const x = a.build(lang), y = b.build(lang);
      return { ...x, name: `${x.name} + ${y.name}`, templateId: 'synth-combo', tags: [...x.tags, ...y.tags], rungs: [...x.rungs, ...y.rungs] };
    },
    checks: [...a.checks, ...b.checks],
  };
}

let cache: DatasetEntry[] | null = null;

export function synthetic(): DatasetEntry[] {
  if (cache) return cache;
  const out: DatasetEntry[] = [];
  const keys = new Set<string>();
  let single = 0;
  FAMILIES.forEach((f, fi) => {
    const r = new Rng(1000 + fi * 7919);
    let made = 0;
    for (let tries = 0; made < f.count && tries < f.count * 6; tries++) {
      const s = f.gen(r, {});
      if (keys.has(s.key)) continue;
      keys.add(s.key);
      made++; single++;
      out.push(entry(s, `syn-${f.name}-${String(made).padStart(4, '0')}`, single % HOLDOUT_EVERY === 0));
    }
  });
  const r = new Rng(4242);
  for (let made = 0, tries = 0; made < COMBOS && tries < COMBOS * 4; tries++) {
    const fa = r.pick(FAMILIES), fb = r.pick(FAMILIES);
    const a = fa.gen(r, { multi: true }), b = fb.gen(r, { multi: true });
    if (a.stem === b.stem) continue;
    const s = combine(a, b, r);
    const names = s.build('en').tags.map((t) => t.name);
    if (new Set(names).size !== names.length || keys.has(s.key)) continue;
    keys.add(s.key);
    made++;
    out.push(entry(s, `syn-combo-${String(made).padStart(4, '0')}`, false));
  }
  return (cache = out);
}
