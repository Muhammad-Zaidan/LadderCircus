import { initialState, readBit, scan } from '../../core/simulator';
import type { DatasetEntry } from './types';

/**
 * Makes hand-written checks stricter without changing what they require:
 *  - a power-up step: every output the checks look at must start in the same state as the reference program
 *    (so a START contact drawn as NC, which runs the machine by itself, is caught);
 *  - every expectation is sampled again one scan later, so an output that flickers scan to scan cannot pass by luck.
 */
export function strengthen(e: DatasetEntry): DatasetEntry {
  const names = new Set(e.checks.flatMap((c) => Object.keys(c.expect ?? {})).map((n) => n.toUpperCase()));
  const p = e.build('en');
  let s = scan(p, initialState(p), 0);
  s = scan(p, s, 0);
  for (let i = 0; i < 2; i++) s = scan(p, s, 10);
  const idle = Object.fromEntries(p.tags.filter((t) => t.kind === 'output' && names.has(t.name.toUpperCase())).map((t) => [t.name, readBit(s, t.id)]));
  const checks = [
    ...(Object.keys(idle).length ? [{ wait: 20, expect: idle, why: 'power-up state' }] : []),
    ...e.checks.flatMap((c) => (c.expect ? [c, { wait: 0, expect: c.expect }] : [c])),
  ];
  return { ...e, checks };
}
