/**
 * Plant models: tiny physics that close the loop between PLC outputs and sensor inputs,
 * so a template can run on its own (pump fills the tank → level switch closes, cylinder moves → limit switch).
 * Plants talk in tag names, which templates keep stable.
 */
import { readBit, type SimState } from '../core/simulator';
import type { Project } from '../core/types';

export interface PlantIO {
  /** current value of an output/memory/timer bit by tag name */
  out: (name: string) => boolean;
  /** inputs the user controls (push buttons) by name */
  input: (name: string) => boolean;
}

export interface Plant<S = Record<string, number>> {
  /** input tag names the plant drives (the simulator panel shows them as automatic) */
  drives: string[];
  init(): S;
  step(s: S, dt: number, io: PlantIO): S;
  sensors(s: S): { bits: Record<string, boolean>; words: Record<string, number> };
}

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const approach = (x: number, target: number, rate: number, dt: number) => (x < target ? Math.min(target, x + rate * dt) : Math.max(target, x - rate * dt));

/* ---- tanks ---- */
export interface TankS extends Record<string, number> { level: number; drain: number; t: number }
const tank = (sensors: (l: number) => { bits: Record<string, boolean>; words: Record<string, number> }, drives: string[]): Plant<TankS> => ({
  drives,
  init: () => ({ level: 0.15, drain: 0.04, t: 0 }),
  step: (s, dt, io) => {
    const fill = io.out('PUMP') ? 0.12 : 0;
    // consumption varies slowly so the hysteresis is visible
    const t = s.t + dt;
    const drain = 0.03 + 0.02 * Math.sin(t / 9);
    return { t, drain, level: clamp(s.level + (fill - drain) * dt) };
  },
  sensors: (s) => sensors(s.level),
});

/* ---- sump: water flows in, a drain pump empties it ---- */
const sump: Plant<TankS> = {
  drives: ['LS_LOW', 'LS_HIGH'],
  init: () => ({ level: 0.5, drain: 0.04, t: 0 }),
  step: (s, dt, io) => {
    const t = s.t + dt;
    const inflow = 0.035 + 0.02 * Math.sin(t / 7);
    return { t, drain: inflow, level: clamp(s.level + (inflow - (io.out('DRAIN_PUMP') ? 0.13 : 0)) * dt) };
  },
  // LS_SUMP: dry-run protection, wet while there is still water at the suction
  sensors: (s) => ({ bits: { LS_LOW: s.level > 0.25, LS_HIGH: s.level > 0.85, LS_OVERFLOW: s.level > 0.95, LS_SUMP: s.level > 0.05 }, words: {} }),
};

/* ---- registry ---- */
export const PLANTS: Record<string, Plant<any>> = {
  // the supply sump always has water; the overflow switch sits just under the rim
  'tank-level': tank((l) => ({ bits: { LS_LOW: l > 0.25, LS_HIGH: l > 0.85, LS_OVERFLOW: l > 0.95, LS_SUMP: true }, words: {} }), ['LS_LOW', 'LS_HIGH']),
  sump,
  'analog-level': tank((l) => ({ bits: {}, words: { LEVEL_RAW: Math.round(l * 4000) } }), ['LEVEL_RAW']),

  temperature: {
    drives: ['TEMP_RAW'],
    init: () => ({ temp: 25 }),
    step: (s, dt, io) => {
      const heat = io.out('HEATER') ? 6 : 0;
      const loss = (s.temp - 25) * 0.04;
      return { temp: Math.max(20, s.temp + (heat - loss) * dt) };
    },
    sensors: (s) => ({ bits: {}, words: { TEMP_RAW: Math.round(s.temp * 20) } }),
  } as Plant<{ temp: number }>,

  mixing: {
    drives: ['LS_HIGH', 'LS_LOW'],
    init: () => ({ level: 0, rot: 0, full: 0, batches: 0 }),
    step: (s, dt, io) => {
      const level = clamp(s.level + ((io.out('V_IN') ? 0.15 : 0) - (io.out('V_OUT') ? 0.2 : 0)) * dt);
      // a batch counts once the tank has been filled and then emptied again
      const done = s.full && level < 0.06;
      return {
        level,
        rot: (s.rot + (io.out('MIXER') ? 360 : 0) * dt) % 360,
        full: done ? 0 : s.full || level > 0.85 ? 1 : 0,
        batches: s.batches + (done ? 1 : 0),
      };
    },
    sensors: (s) => ({ bits: { LS_HIGH: s.level > 0.9, LS_LOW: s.level > 0.05 }, words: {} }),
  } as Plant<{ level: number; rot: number; full: number; batches: number }>,

  'conveyor-count': {
    drives: ['SENSOR'],
    init: () => ({ pos: 0, items: 0 }),
    step: (s, dt, io) => ({ ...s, pos: io.out('MOTOR') ? s.pos + 0.25 * dt : s.pos }),
    // a box every 0.25 belt-units; the sensor sees it for the first 40 % of each pitch
    sensors: (s) => ({ bits: { SENSOR: ((s.pos % 0.25) / 0.25) > 0.55 && ((s.pos % 0.25) / 0.25) < 0.8 }, words: {} }),
  } as Plant<{ pos: number; items: number }>,

  filling: {
    drives: ['BOTTLE'],
    init: () => ({ pos: 0.1, fill: 0, filled: 0, short: 0, spill: 0 }),
    step: (s, dt, io) => {
      let { pos, fill, filled, short, spill } = s;
      if (io.out('CONVEYOR')) pos += 0.12 * dt;
      // the bottle under the nozzle is the one whose centre is within 0.04 of 0.5 (spacing 0.3)
      const phase = ((pos % 0.3) + 0.3) % 0.3;
      const under = Math.abs(phase - 0.15) < 0.035;
      if (io.out('V_FILL')) { if (under) fill = clamp(fill + 0.5 * dt); else spill += dt; }
      if (!under && fill > 0) { filled += 1; if (fill < 0.9) short += 1; fill = 0; }
      return { pos, fill, filled, short, spill };
    },
    sensors: (s) => {
      const phase = ((s.pos % 0.3) + 0.3) % 0.3;
      return { bits: { BOTTLE: Math.abs(phase - 0.15) < 0.035 }, words: {} };
    },
  } as Plant<{ pos: number; fill: number; filled: number; short: number; spill: number }>,

  'pick-place': {
    drives: ['LS_UP', 'LS_DOWN', 'LS_LEFT', 'LS_RIGHT'],
    init: () => ({ z: 0, x: 0, grip: 0, carried: 0, partAt: 0, moved: 0 }),
    step: (s, dt, io) => {
      const z = approach(s.z, io.out('Y_DOWN') ? 1 : 0, 1.6, dt);
      const x = approach(s.x, io.out('Y_RIGHT') ? 1 : 0, 0.9, dt);
      const grip = approach(s.grip, io.out('Y_GRIP') ? 1 : 0, 4, dt);
      let { carried, partAt, moved } = s;
      // pick when gripper closes at the bottom-left; drop at the bottom-right
      if (grip > 0.9 && z > 0.95 && x < 0.05 && partAt === 0) { carried = 1; partAt = -1; }
      if (grip < 0.1 && carried && z > 0.95 && x > 0.95) { carried = 0; partAt = 1; moved += 1; }
      else if (grip < 0.1 && carried) { carried = 0; partAt = 2; } // released elsewhere: the part falls
      if ((partAt === 1 || partAt === 2) && x < 0.05 && z < 0.05) partAt = 0; // a new part appears at the pick point
      return { z, x, grip, carried, partAt, moved };
    },
    sensors: (s) => ({ bits: { LS_UP: s.z < 0.03, LS_DOWN: s.z > 0.97, LS_LEFT: s.x < 0.03, LS_RIGHT: s.x > 0.97 }, words: {} }),
  } as Plant<{ z: number; x: number; grip: number; carried: number; partAt: number; moved: number }>,

  elevator: {
    drives: ['LS1', 'LS2', 'LS3'],
    init: () => ({ y: 0 }),
    step: (s, dt, io) => {
      const v = (io.out('MOTOR_UP') ? 0.45 : 0) - (io.out('MOTOR_DOWN') ? 0.45 : 0);
      return { y: clamp(s.y + v * dt, 0, 2) };
    },
    sensors: (s) => ({ bits: { LS1: Math.abs(s.y - 0) < 0.04, LS2: Math.abs(s.y - 1) < 0.04, LS3: Math.abs(s.y - 2) < 0.04 }, words: {} }),
  } as Plant<{ y: number }>,

  /* Sliding gate with end limits and a photo-eye. One car arrives at 3 s, waits until the gate is open,
     then drives through slowly; the beam is blocked while it is in the gateway (car 0.2..0.8). */
  gate: {
    drives: ['LS_OPEN', 'LS_CLOSED', 'PHOTO'],
    init: () => ({ pos: 0, t: 0, car: -1, cars: 0 }),
    step: (s, dt, io) => {
      const v = (io.out('M_OPEN') ? 0.2 : 0) - (io.out('M_CLOSE') ? 0.2 : 0);
      const pos = clamp(s.pos + v * dt);
      const t = s.t + dt;
      let { car, cars } = s;
      if (car === -1 && t >= 3) car = 0;
      else if (car === 0 && pos >= 0.95) car = 0.001;
      else if (car > 0 && car < 1) car = Math.min(1, car + 0.2 * dt);
      else if (car >= 1 && car < 2) { car = 2; cars += 1; }
      return { pos, t, car, cars };
    },
    sensors: (s) => ({ bits: { LS_OPEN: s.pos >= 0.995, LS_CLOSED: s.pos <= 0.005, PHOTO: s.car >= 0.2 && s.car <= 0.8 }, words: {} }),
  } as Plant<{ pos: number; t: number; car: number; cars: number }>,
};

export function plantFor(p: Project): Plant<any> | null {
  const pl = p.templateId ? PLANTS[p.templateId] : undefined;
  if (!pl) return null;
  // only use the plant if every tag it drives still exists under the same name
  const names = new Set(p.tags.map((t) => t.name));
  return pl.drives.every((d) => names.has(d)) ? pl : null;
}

/** Map plant sensor names to tag ids for injection into the scan. */
export function sensorOverrides(p: Project, pl: Plant<any>, ps: unknown) {
  const byName = new Map(p.tags.map((t) => [t.name, t.id]));
  const out = pl.sensors(ps as never);
  const bits: Record<string, boolean> = {}, words: Record<string, number> = {};
  for (const [n, v] of Object.entries(out.bits)) { const id = byName.get(n); if (id) bits[id] = v; }
  for (const [n, v] of Object.entries(out.words)) { const id = byName.get(n); if (id) words[id] = v; }
  return { bits, words };
}

export function plantIO(p: Project, s: SimState): PlantIO {
  const byName = new Map(p.tags.map((t) => [t.name, t.id]));
  return {
    out: (n) => { const id = byName.get(n); return id ? readBit(s, id) : false; },
    input: (n) => { const id = byName.get(n); return id ? !!s.bits[id] : false; },
  };
}
