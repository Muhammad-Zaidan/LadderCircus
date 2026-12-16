import type { Project } from '../core/types';
import { DATASET } from '../ai/dataset';
import { AND, B, CMP, NC, NO, OR, OUT, k, tag } from '../templates/dsl';
import { TEMPLATES, defaults } from '../templates';
import { activeCoupling, autoBind, couplingSensors, suggestPlant } from './couple';
import { commission, runCommissioning } from './commission';
import { SPECS, SPEC_BY_ID } from './specs';

const link = (p: Project, id: string, extra: Partial<NonNullable<Project['plant']>> = {}): Project => {
  const r = autoBind(p, SPEC_BY_ID[id]);
  return { ...p, plant: { id, bind: r.bind, ...extra } };
};

/** A sliding gate program the way a user or the AI would write it; `photo` adds the photo-eye stop. */
function gateProgram(photo: boolean): Project {
  const b = new B('en');
  const po = b.input('PB_OPEN', 'Open button'), pc = b.input('PB_CLOSE', 'Close button');
  const lo = b.input('LS_OPEN', 'Gate fully open', 'switch'), lc = b.input('LS_CLOSED', 'Gate fully closed', 'switch');
  const pe = photo ? b.input('PHOTO', 'Photo-eye, ON when blocked', 'sensor') : '';
  const ko = b.output('KM_OPEN', 'Open motor'), kc = b.output('KM_CLOSE', 'Close motor');
  b.r([OR(NO(po), NO(ko), ...(photo ? [AND(NO(pe), NO(kc))] : [])), NC(lo)], [OUT(ko)], 'Open', '');
  b.r([OR(NO(pc), NO(kc)), NC(lc), ...(photo ? [NC(pe)] : []), NC(ko)], [OUT(kc)], 'Close', '');
  return b.project('Gate', '', 'user');
}

describe('virtual commissioning', () => {
  it('every template with a plant passes its acceptance test', () => {
    const ids = new Set(SPECS.map((s) => s.id));
    let n = 0;
    for (const t of TEMPLATES.filter((x) => ids.has(x.id))) {
      const p = t.build(defaults(t), 'en');
      const c = activeCoupling(p);
      expect(c, t.id).toBeTruthy();
      expect(c!.missing, t.id).toEqual([]);
      const r = runCommissioning(p, c!);
      expect(r.violations, t.id).toEqual([]);
      expect(r.checks.filter((x) => !x.ok).map((x) => x.say.en), t.id).toEqual([]);
      n++;
    }
    expect(n).toBe(8); // the sump plant has no template of its own
  });

  it('the fault matrix finds the single point of failure of the tank', async () => {
    const t = TEMPLATES.find((x) => x.id === 'tank-level')!;
    const p = t.build(defaults(t), 'en');
    const rep = await commission(p, activeCoupling(p)!);
    expect(rep.base.pass).toBe(true);
    const bad = rep.faults.filter((f) => f.verdict === 'unsafe');
    expect(bad.map((f) => `${f.fault.sig}:${f.fault.mode}`)).toEqual(['LS_HIGH:stuck0']);
    expect(bad[0].run.violations[0].inv).toBe('overflow');
  });

  it('a gate without a photo-eye closes onto the car; with one it is safe', () => {
    const unsafe = link(gateProgram(false), 'gate');
    const r1 = runCommissioning(unsafe, activeCoupling(unsafe)!);
    expect(r1.safe).toBe(false);
    expect(r1.violations.map((v) => v.inv)).toContain('crush');

    const safe = link(gateProgram(true), 'gate');
    expect(safe.plant!.bind.PHOTO).toBeTruthy();
    const r2 = runCommissioning(safe, activeCoupling(safe)!);
    expect(r2.violations).toEqual([]);
    expect(r2.pass).toBe(true);
  });

  it('wires renamed tags by alias and comment, and honours NC sensors', () => {
    const b = new B('en');
    const lo = b.input('FLOAT_LO', 'Low float', 'switch');
    const hi = b.input('B2', 'High level float, NC contact', 'switch');
    const run = b.input('SS_AUTO', 'Auto selector', 'switch');
    const pump = b.output('POMPA1', 'Pompa air');
    // NC high float: input ON = not yet high
    b.r([NO(run), OR(NC(lo), NO(pump)), NO(hi)], [OUT(pump)], 'Pump', '');
    const p = b.project('Tank', '', 'user');
    const r = autoBind(p, SPEC_BY_ID['tank-level']);
    const names = Object.fromEntries(Object.entries(r.bind).map(([k, v]) => [k, p.tags.find((t) => t.id === v)!.name]));
    expect(names).toMatchObject({ LS_LOW: 'FLOAT_LO', LS_HIGH: 'B2', PUMP: 'POMPA1', AUTO: 'SS_AUTO' });
    expect(suggestPlant(p)?.spec.id).toBe('tank-level');

    // taken as NO the program never sees "not high", so the pump never runs; marked NC it regulates
    const no = runCommissioning(link(p, 'tank-level'), activeCoupling(link(p, 'tank-level'))!);
    expect(no.pass).toBe(false);
    expect(no.violations.map((v) => v.inv)).toContain('dry');
    const nc = link(p, 'tank-level', { invert: ['LS_HIGH'] });
    expect(runCommissioning(nc, activeCoupling(nc)!).pass).toBe(true);
  });

  it('scales analog values by the engineering range in the tag comment', () => {
    const b = new B('en');
    const lv = b.analog('LT101', 'Tank level, 0–1000 = 0–50 %', 1000);
    const pump = b.output('KM_PUMP', 'Fill pump');
    b.r([CMP(tag(lv), '<', k(1000))], [OUT(pump)], 'x', '');
    const p = link(b.project('A', '', 'user'), 'analog-level');
    const c = activeCoupling(p)!;
    expect(c.range.LEVEL_RAW).toBe(50);
    // 25 % in the tank is half of this transmitter's 0–50 % span
    const o = couplingSensors(p, c, { level: 0.25, drain: 0, t: 0 });
    expect(o.words[lv]).toBe(500);
    // above its span it saturates
    expect(couplingSensors(p, c, { level: 0.8, drain: 0, t: 0 }).words[lv]).toBe(1000);
  });

  it('injected faults reach the PLC the way a broken wire would', () => {
    const t = TEMPLATES.find((x) => x.id === 'tank-level')!;
    const p = t.build(defaults(t), 'en');
    const id = (n: string) => p.tags.find((x) => x.name === n)!.id;
    const ps = { level: 0.9, drain: 0, t: 0 };
    expect(couplingSensors(p, activeCoupling(p)!, ps).bits[id('LS_HIGH')]).toBe(true);
    expect(couplingSensors(p, activeCoupling(p, [{ sig: 'LS_HIGH', mode: 'stuck0' }])!, ps).bits[id('LS_HIGH')]).toBe(false);
    expect(couplingSensors(p, activeCoupling(p, [{ sig: 'LS_LOW', mode: 'stuck1' }])!, { ...ps, level: 0 }).bits[id('LS_LOW')]).toBe(true);
  });

  it('a plant link survives in the project and "none" switches the template plant off', () => {
    const t = TEMPLATES.find((x) => x.id === 'filling')!;
    const p = t.build(defaults(t), 'en');
    expect(activeCoupling({ ...p, plant: { id: 'none', bind: {} } })).toBeNull();
    const round = JSON.parse(JSON.stringify(link(p, 'filling'))) as Project;
    expect(activeCoupling(round)!.missing).toEqual([]);
  });

  it('suggests a plant for dataset programs and they commission cleanly', () => {
    const want: Record<string, string> = { 'garage-door': 'gate', mixing: 'mixing', 'pick-place': 'pick-place', elevator: 'elevator', filling: 'filling' };
    for (const [id, plant] of Object.entries(want)) {
      const e = DATASET.find((x) => x.id.replace(/-\d+$/, '') === id)!;
      const p = e.build('en');
      const s = suggestPlant(p);
      expect(s?.spec.id, id).toBe(plant);
      const r = runCommissioning(p, activeCoupling({ ...p, plant: { id: plant, bind: s!.bind } })!);
      expect(r.pass, `${id}: ${JSON.stringify(r.violations)} ${r.checks.filter((x) => !x.ok).map((x) => x.say.en)}`).toBe(true);
    }
    // fill tanks land on the tank plant, drain tanks on the sump plant, and all of them commission cleanly
    const tanks = DATASET.filter((e) => e.id.startsWith('syn-tank-')).slice(0, 40);
    let ok = 0, matched = 0;
    const seen = new Set<string>();
    for (const e of tanks) {
      const p = e.build('en');
      const s = suggestPlant(p);
      if (!s || !['tank-level', 'sump'].includes(s.spec.id)) continue;
      seen.add(s.spec.id);
      expect(p.tags.find((t) => t.id === s.bind[s.spec.id === 'sump' ? 'DRAIN_PUMP' : 'PUMP'])!.name).toBe(s.spec.id === 'sump' ? 'KM_DRAIN' : 'KM_PUMP');
      matched++;
      if (runCommissioning(p, activeCoupling({ ...p, plant: { id: s.spec.id, bind: s.bind } })!).pass) ok++;
    }
    expect(matched).toBeGreaterThan(30);
    expect([...seen].sort()).toEqual(['sump', 'tank-level']);
    expect(ok).toBe(matched);
  });
});
