/**
 * Virtual commissioning: a plant model is coupled to any program through a signal binding,
 * so the program can be tested against the machine before it meets the real one.
 */
import type { Plant } from '../viz/plants';

export interface Txt { id: string; en: string }

/** sensor: the plant drives a PLC input; actuator: a PLC output drives the plant; operator: a button the test script presses */
export type Role = 'sensor' | 'actuator' | 'operator';

export interface Signal {
  name: string;
  role: Role;
  kind?: 'bit' | 'word';
  say: Txt;
  /** tag names that probably mean this signal (tested against the upper-cased tag name) */
  alias?: RegExp;
  /** words in the tag comment that point at this signal */
  hint?: RegExp;
  optional?: boolean;
  /** word sensors: full-scale raw value the plant produces, and the engineering value it stands for (e.g. 200 °C) */
  full?: number;
  range?: number;
  unit?: string;
}

export interface Invariant {
  id: string;
  severity: 'safety' | 'process';
  say: Txt;
  /** what to change in the program when this is violated */
  fix: Txt;
  /** the condition must hold this long before it counts (debounce), ms */
  holdMs?: number;
  /** true when violated. `cmd` reads the PLC command of an actuator signal (before any injected fault). */
  bad(ps: any, cmd: (sig: string) => boolean, prev: any): boolean;
}

export type StepAct = 'engage' | 'press' | 'release';
export interface ScriptStep { at: number; sig: string; act: StepAct; say?: Txt }

export interface Violation { inv: string; t: number; ms: number }

export interface RunSummary {
  durMs: number;
  /** rising edges of every actuator command */
  starts: Record<string, number>;
  /** ms each actuator command was on */
  onMs: Record<string, number>;
  /** final plant state */
  ps: any;
  /** min/max of every numeric plant field after the warm-up (the first quarter of the run) */
  min: Record<string, number>;
  max: Record<string, number>;
  violations: Violation[];
}

export interface Check { say: Txt; ok: boolean; detail?: string }
export interface Kpi { say: Txt; value: string }

export interface PlantSpec {
  id: string;
  title: Txt;
  summary: Txt;
  plant: Plant<any>;
  signals: Signal[];
  invariants: Invariant[];
  /** operator actions of the acceptance test, on simulation time */
  script: ScriptStep[];
  durMs: number;
  checks(r: RunSummary): Check[];
  kpis(r: RunSummary): Kpi[];
}

export type FaultMode = 'stuck0' | 'stuck1' | 'dead';
export interface Fault { sig: string; mode: FaultMode }

/** What a project stores: which plant, which tag each signal is wired to, and which sensors are NC (inverted). */
export interface PlantLink { id: string; bind: Record<string, string>; invert?: string[]; range?: Record<string, number> }
