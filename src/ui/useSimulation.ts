import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initialState, readBit, scan, type SimState } from '../core/simulator';
import type { Project } from '../core/types';
import type { Plant } from '../viz/plants';
import { activeCoupling, couplingIO, couplingSensors, drivenTags, type Coupling } from '../vc/couple';
import type { Fault } from '../vc/types';

const SCAN_MS = 10;
const SAMPLE_MS = 50;
const HISTORY_MS = 30_000;

export interface Sample { t: number; v: Record<string, number> }
export interface SimEvent { t: number; kind: 'input' | 'rung-on' | 'rung-off'; id: string; value?: boolean }

/** Runs the scan loop on animation frames while `active`, with an optional plant model closing the loop. */
export function useSimulation(project: Project, active: boolean, opts: { withPlant?: boolean } = {}) {
  const coupling: Coupling | null = useMemo(() => (opts.withPlant === false ? null : activeCoupling(project)), [project, opts.withPlant]);
  const plant: Plant<any> | null = coupling?.spec.plant ?? null;
  const [faults, setFaultList] = useState<Fault[]>([]);
  const faultsRef = useRef<Fault[]>([]);
  const couplingRef = useRef(coupling);
  const [state, setState] = useState<SimState>(() => scan(project, initialState(project), 0));
  const [plantState, setPlantState] = useState<unknown>(() => plant?.init() ?? null);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const ref = useRef(state);
  const plantRef = useRef<unknown>(plantState);
  const inputs = useRef<Record<string, boolean>>({});
  const analog = useRef<Record<string, number>>({});
  const projRef = useRef(project);
  const plantObj = useRef(plant);
  const history = useRef<Sample[]>([]);
  const events = useRef<SimEvent[]>([]);
  const lastSample = useRef(-SAMPLE_MS);
  const [, bump] = useState(0);

  const apply = (st: SimState): SimState => {
    let bits = { ...st.bits, ...inputs.current };
    let words = { ...st.words, ...analog.current };
    const c = couplingRef.current;
    if (c && plantRef.current) {
      const o = couplingSensors(projRef.current, { ...c, faults: faultsRef.current }, plantRef.current);
      bits = { ...bits, ...o.bits };
      words = { ...words, ...o.words };
    }
    return { ...st, bits, words };
  };

  const record = (prev: SimState, s: SimState) => {
    const p = projRef.current;
    for (const r of p.rungs) {
      const a = !!prev.rungPower[r.id], b = !!s.rungPower[r.id];
      if (a !== b) events.current.push({ t: s.time, kind: b ? 'rung-on' : 'rung-off', id: r.id });
    }
    for (const t of p.tags) if (t.kind === 'input' && !!prev.bits[t.id] !== !!s.bits[t.id]) events.current.push({ t: s.time, kind: 'input', id: t.id, value: !!s.bits[t.id] });
    if (events.current.length > 400) events.current.splice(0, events.current.length - 400);
    if (s.time - lastSample.current >= SAMPLE_MS) {
      lastSample.current = s.time;
      const v: Record<string, number> = {};
      for (const t of p.tags) v[t.id] = t.kind === 'word' ? (s.words[t.id] ?? 0) : readBit(s, t.id) ? 1 : 0;
      history.current.push({ t: s.time, v });
      const cut = s.time - HISTORY_MS;
      while (history.current.length && history.current[0].t < cut) history.current.shift();
    }
  };

  const restart = useCallback(() => {
    history.current = [];
    events.current = [];
    lastSample.current = -SAMPLE_MS;
    plantRef.current = plantObj.current?.init() ?? null;
    setPlantState(plantRef.current);
    const s = scan(projRef.current, apply(initialState(projRef.current)), 0);
    ref.current = s;
    setState(s);
  }, []);

  // Restart when the program structure changes so stale state never lingers.
  useEffect(() => {
    projRef.current = project;
    couplingRef.current = coupling;
    plantObj.current = plant;
    restart();
  }, [project, coupling, plant, restart]);

  useEffect(() => {
    if (!active || paused) return;
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const tick = (now: number) => {
      carry += Math.min(250, now - last) * speed;
      last = now;
      let s = ref.current;
      let n = 0;
      while (carry >= SCAN_MS && n < 2000) {
        const pl = plantObj.current, c = couplingRef.current;
        if (pl && c) plantRef.current = pl.step(plantRef.current as never, SCAN_MS / 1000, couplingIO({ ...c, faults: faultsRef.current }, s));
        const next = scan(projRef.current, apply(s), SCAN_MS);
        record(s, next);
        s = next;
        carry -= SCAN_MS;
        n++;
      }
      if (n) { ref.current = s; setState(s); if (plantObj.current) setPlantState(plantRef.current); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, paused, speed]);

  const kick = () => {
    const prev = ref.current;
    const s = scan(projRef.current, apply(prev), 0);
    record(prev, s);
    ref.current = s;
    setState(s);
    bump((x) => x + 1);
  };

  const setInput = useCallback((tag: string, v: boolean) => {
    inputs.current = { ...inputs.current, [tag]: v };
    kick(); // scan immediately so a quick tap is never missed, even when paused
  }, []);

  const setWord = useCallback((tag: string, v: number) => {
    analog.current = { ...analog.current, [tag]: v };
    kick();
  }, []);

  const reset = useCallback(() => {
    inputs.current = {};
    analog.current = {};
    restart();
  }, [restart]);

  /** Inject faults on the plant wiring while the simulation runs (stuck sensors, dead actuators). */
  const setFaults = useCallback((f: Fault[]) => {
    faultsRef.current = f;
    setFaultList(f);
    kick();
  }, []);

  const driven = useMemo(() => drivenTags(coupling), [coupling]);

  return {
    state, setInput, setWord, reset, paused, setPaused, speed, setSpeed,
    plant, plantState, driven, coupling, faults, setFaults,
    history: history.current, events: events.current,
  };
}
