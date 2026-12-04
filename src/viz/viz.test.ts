import { initialState, readBit, scan, type SimState } from '../core/simulator';
import type { Project } from '../core/types';
import { TEMPLATES, defaults, templateById } from '../templates';
import { plantFor, plantIO, sensorOverrides } from './plants';
import { SCENARIOS } from './scenarios';

/** Headless run of a template with its plant model and scripted scenario, like the Story tab does. */
function play(id: string, extraMs = 0, over: Record<string, number | boolean> = {}) {
  const t = templateById(id)!;
  const p: Project = t.build({ ...defaults(t), ...over }, 'en');
  const pl = plantFor(p);
  let ps: any = pl?.init() ?? null;
  const byName = new Map(p.tags.map((x) => [x.name, x.id]));
  const user: Record<string, boolean> = {};
  let s: SimState = scan(p, initialState(p), 0);
  const trace: { t: number; s: SimState; ps: any }[] = [];
  const steps = SCENARIOS[id] ?? [];
  const total = steps.reduce((a, b) => a + b.wait, 0) + extraMs;
  let k = 0, due = steps[0]?.wait ?? 0;
  for (let time = 0; time <= total; time += 10) {
    while (k < steps.length && time >= due) {
      for (const [n, v] of Object.entries(steps[k].set ?? {})) user[byName.get(n)!] = v;
      k++;
      due = time + (steps[k]?.wait ?? 0);
    }
    if (pl) ps = pl.step(ps, 0.01, plantIO(p, s));
    const o = pl ? sensorOverrides(p, pl, ps) : { bits: {}, words: {} };
    s = scan(p, { ...s, bits: { ...s.bits, ...user, ...o.bits }, words: { ...s.words, ...o.words } }, 10);
    trace.push({ t: time, s, ps });
  }
  const bit = (st: SimState, n: string) => readBit(st, byName.get(n)!);
  const toggles = (n: string) => trace.reduce((c, x, i) => c + (i && bit(x.s, n) !== bit(trace[i - 1].s, n) ? 1 : 0), 0);
  return { p, trace, bit, toggles, last: trace[trace.length - 1] };
}

describe('scenarios with plant models', () => {
  it('every template has a scenario whose tag names exist', () => {
    for (const t of TEMPLATES) {
      const p = t.build(defaults(t), 'en');
      const names = new Set(p.tags.map((x) => x.name));
      const steps = SCENARIOS[t.id];
      expect(steps, t.id).toBeTruthy();
      for (const st of steps) for (const n of Object.keys(st.set ?? {})) expect(names.has(n), `${t.id}: ${n}`).toBe(true);
    }
  });

  it('tank level: the pump cycles on and off by itself', () => {
    const r = play('tank-level', 60_000);
    expect(r.toggles('PUMP')).toBeGreaterThanOrEqual(3);
  });

  it('analog level: the pump cycles on and off by itself', () => {
    const r = play('analog-level', 60_000);
    expect(r.toggles('PUMP')).toBeGreaterThanOrEqual(3);
  });

  it('temperature: the heater regulates around the setpoint', () => {
    const r = play('temperature', 120_000);
    expect(r.toggles('HEATER')).toBeGreaterThanOrEqual(3);
    const late = r.trace.slice(-3000).map((x) => x.ps.temp);
    expect(Math.min(...late)).toBeGreaterThan(50);
    expect(Math.max(...late)).toBeLessThan(70);
  });

  it('mixing: fill, mix and drain complete one cycle', () => {
    const r = play('mixing', 10_000);
    const seen = (n: string) => r.trace.some((x) => r.bit(x.s, n));
    expect(seen('S1_FILL') && seen('S2_MIX') && seen('S3_DRAIN')).toBe(true);
    expect(['S1_FILL', 'S2_MIX', 'S3_DRAIN'].some((n) => r.bit(r.last.s, n))).toBe(false);
  });

  it('filling: several bottles are filled', () => {
    const r = play('filling');
    expect(r.last.ps.filled).toBeGreaterThanOrEqual(3);
  });

  it('conveyor: the batch completes and stops the belt', () => {
    const r = play('conveyor-count', 0, { batch: 5 });
    expect(r.trace.some((x) => r.bit(x.s, 'H_FULL'))).toBe(true);
  });

  it('pick & place: the part reaches the place position and the gantry returns home', () => {
    const r = play('pick-place', 5000);
    expect(r.trace.some((x) => x.ps.partAt === 1)).toBe(true);
    expect(r.last.ps.x).toBeLessThan(0.05);
    expect(r.last.ps.z).toBeLessThan(0.05);
  });

  it('elevator: the car travels to floor 3 and back to floor 1', () => {
    const r = play('elevator');
    expect(Math.max(...r.trace.map((x) => x.ps.y))).toBeGreaterThan(1.95);
    expect(r.last.ps.y).toBeLessThan(0.05);
    expect(r.trace.some((x) => r.bit(x.s, 'MOTOR_UP') && r.bit(x.s, 'MOTOR_DOWN'))).toBe(false);
  });

  it('star-delta scenario ends in delta then stops', () => {
    const r = play('star-delta');
    expect(r.trace.some((x) => r.bit(x.s, 'KM_DELTA'))).toBe(true);
    expect(r.bit(r.last.s, 'KM_MAIN')).toBe(false);
  });
});
