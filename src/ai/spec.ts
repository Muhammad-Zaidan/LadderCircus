/**
 * Compact JSON format the language model writes ("LadderSpec"), plus a strict validator that turns it
 * into the app's Project model. Names instead of ids, nested and/or expressions instead of trees.
 */
import { contact, newTag, parallel, rung, series, uid } from '../core/model';
import type { CompareOp, LogicNode, Operand, OutputEl, Project, Tag, TagKind } from '../core/types';

export type SpecOperand = string | number;
export type SpecExpr =
  | { no: string } | { nc: string } | { rise: string } | { fall: string }
  | { cmp: [SpecOperand, string, SpecOperand] }
  | { and: SpecExpr[] } | { or: SpecExpr[] };
export type SpecOut =
  | { coil: string } | { set: string } | { reset: string }
  | { timer: string; type?: string; seconds: number }
  | { counter: string; type?: string; preset: number; reset?: string }
  | { math: string; out: string; a?: SpecOperand; b?: SpecOperand };
export interface SpecTag { name: string; kind: string; device?: string; comment?: string }
export interface SpecRung { title?: string; comment?: string; logic: SpecExpr | null; outputs: SpecOut[] }
export interface LadderSpec { name?: string; description?: string; tags?: SpecTag[]; rungs: SpecRung[] }

const KINDS: TagKind[] = ['input', 'output', 'memory', 'timer', 'counter', 'word'];
const OPS: CompareOp[] = ['=', '<>', '>', '>=', '<', '<='];

export interface ValidationResult { project: Project | null; errors: string[]; warnings: string[] }

/** Pull a JSON object out of a model reply (handles ```json fences and leading prose). */
export function extractJson(text: string): unknown {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object found in the reply.');
  return JSON.parse(body.slice(start, end + 1));
}

const norm = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');

export function specToProject(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object') return { project: null, errors: ['Top level must be a JSON object.'], warnings };
  const spec = raw as LadderSpec;
  if (!Array.isArray(spec.rungs) || spec.rungs.length === 0) return { project: null, errors: ['"rungs" must be a non-empty array.'], warnings };
  if (spec.rungs.length > 80) errors.push('Too many rungs (max 80).');

  const tags = new Map<string, Tag>();
  for (const t of spec.tags ?? []) {
    if (!t || typeof t.name !== 'string' || !t.name.trim()) { errors.push('Every tag needs a "name".'); continue; }
    const name = norm(t.name);
    if (!KINDS.includes(t.kind as TagKind)) { errors.push(`Tag ${name}: kind must be one of ${KINDS.join(', ')}.`); continue; }
    if (tags.has(name)) { errors.push(`Tag ${name} is declared twice.`); continue; }
    const tag = newTag(t.kind as TagKind, name, typeof t.comment === 'string' ? t.comment : undefined);
    if (tag.kind === 'input') tag.device = (['pushbutton', 'switch', 'sensor'] as const).find((d) => d === t.device) ?? 'pushbutton';
    if (tag.kind === 'word' && t.device === 'analog') { tag.device = 'analog'; tag.max = Number((t as { max?: number }).max) > 0 ? Number((t as { max?: number }).max) : 4000; }
    tags.set(name, tag);
  }
  // Undeclared tags: infer their kind from how outputs use them before reading any contact.
  const inferred = new Map<string, TagKind>();
  for (const r of spec.rungs) for (const o of (Array.isArray(r?.outputs) ? r.outputs : []) as Record<string, unknown>[]) {
    if (!o || typeof o !== 'object') continue;
    const put = (n: unknown, k: TagKind) => { if (typeof n === 'string' && !inferred.has(norm(n))) inferred.set(norm(n), k); };
    if ('timer' in o) put(o.timer, 'timer');
    else if ('counter' in o) put(o.counter, 'counter');
    else if ('math' in o) put(o.out, 'word');
    else put(o.coil ?? o.set ?? o.reset, 'output');
  }
  const need = (name: unknown, kinds: TagKind[], where: string, fallback: TagKind): string | null => {
    const create = typeof name === 'string' && inferred.has(norm(name)) && kinds.includes(inferred.get(norm(name))!) ? inferred.get(norm(name))! : fallback;
    if (typeof name !== 'string' || !name.trim()) { errors.push(`${where}: missing tag name.`); return null; }
    const n = norm(name);
    let t = tags.get(n);
    if (!t) {
      t = newTag(create, n);
      if (create === 'input') t.device = 'pushbutton';
      tags.set(n, t);
      warnings.push(`Tag ${n} was not declared; added as ${create}.`);
    }
    if (!kinds.includes(t.kind)) { errors.push(`${where}: ${n} is a ${t.kind}, expected ${kinds.join(' or ')}.`); return null; }
    return t.id;
  };
  const operand = (o: unknown, where: string): Operand | null => {
    if (typeof o === 'number' && Number.isFinite(o)) return { value: Math.trunc(o) };
    if (typeof o === 'string' && /^-?\d+$/.test(o.trim())) return { value: parseInt(o, 10) };
    const id = need(o, ['word', 'timer', 'counter'], where, 'word');
    return id ? { tag: id } : null;
  };

  const expr = (e: unknown, where: string, depth = 0): LogicNode | null => {
    if (depth > 8) { errors.push(`${where}: expression nested too deeply.`); return null; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) { errors.push(`${where}: each expression must be an object like {"no":"TAG"}.`); return null; }
    const o = e as Record<string, unknown>;
    const keys = Object.keys(o);
    if (keys.length !== 1) { errors.push(`${where}: expression must have exactly one key, got ${keys.join(', ') || 'none'}.`); return null; }
    const [k] = keys;
    const v = o[k];
    switch (k) {
      case 'no': case 'nc': case 'rise': case 'fall': {
        const id = need(v, ['input', 'output', 'memory', 'timer', 'counter'], where, 'input');
        return id ? contact(id, k === 'no' ? 'NO' : k === 'nc' ? 'NC' : k === 'rise' ? 'P' : 'N') : null;
      }
      case 'cmp': {
        if (!Array.isArray(v) || v.length !== 3) { errors.push(`${where}: "cmp" needs [a, op, b].`); return null; }
        const op = String(v[1]).replace('==', '=').replace('!=', '<>') as CompareOp;
        if (!OPS.includes(op)) { errors.push(`${where}: compare operator must be one of ${OPS.join(' ')}.`); return null; }
        const a = operand(v[0], where), b = operand(v[2], where);
        return a && b ? { kind: 'compare', id: uid('k'), op, a, b } : null;
      }
      case 'and': case 'or': {
        if (!Array.isArray(v) || v.length === 0) { errors.push(`${where}: "${k}" needs a non-empty array.`); return null; }
        const kids = v.map((x, i) => expr(x, `${where}.${k}[${i}]`, depth + 1)).filter((x): x is LogicNode => !!x);
        if (kids.length !== v.length) return null;
        return k === 'and' ? series(...kids) : parallel(...kids);
      }
      default:
        errors.push(`${where}: unknown expression key "${k}" (use no, nc, rise, fall, cmp, and, or).`);
        return null;
    }
  };

  const outputsFor = (list: unknown, where: string): OutputEl[] => {
    if (!Array.isArray(list) || list.length === 0) { errors.push(`${where}: "outputs" must be a non-empty array.`); return []; }
    const out: OutputEl[] = [];
    list.forEach((x, i) => {
      const w = `${where}.outputs[${i}]`;
      if (!x || typeof x !== 'object') { errors.push(`${w}: output must be an object.`); return; }
      const o = x as Record<string, unknown>;
      if ('coil' in o || 'set' in o || 'reset' in o && !('counter' in o)) {
        const mode = 'coil' in o ? 'out' : 'set' in o ? 'set' : 'reset';
        const id = need(o.coil ?? o.set ?? o.reset, ['output', 'memory'], w, 'output');
        if (id) out.push({ kind: 'coil', id: uid('o'), tag: id, mode });
      } else if ('timer' in o) {
        const type = (['TON', 'TOF', 'TP'] as const).find((t) => t === String(o.type ?? 'TON').toUpperCase());
        const secs = Number(o.seconds);
        if (!type) errors.push(`${w}: timer type must be TON, TOF or TP.`);
        if (!(secs > 0 && secs <= 9999)) errors.push(`${w}: "seconds" must be a number between 0 and 9999.`);
        const id = need(o.timer, ['timer'], w, 'timer');
        if (id && type && secs > 0) out.push({ kind: 'timer', id: uid('o'), tag: id, type, presetMs: Math.round(secs * 10) * 100 });
      } else if ('counter' in o) {
        const type = (['CTU', 'CTD'] as const).find((t) => t === String(o.type ?? 'CTU').toUpperCase());
        const preset = Number(o.preset);
        if (!type) errors.push(`${w}: counter type must be CTU or CTD.`);
        if (!(Number.isInteger(preset) && preset > 0 && preset <= 9999)) errors.push(`${w}: "preset" must be an integer 1–9999.`);
        const id = need(o.counter, ['counter'], w, 'counter');
        const rst = o.reset !== undefined ? need(o.reset, ['input', 'memory', 'output', 'timer', 'counter'], w, 'input') : undefined;
        if (id && type && preset > 0) out.push({ kind: 'counter', id: uid('o'), tag: id, type, preset, reset: rst ?? undefined });
      } else if ('math' in o) {
        const op = (['MOV', 'ADD', 'SUB', 'MUL', 'DIV', 'INC', 'DEC'] as const).find((t) => t === String(o.math).toUpperCase());
        if (!op) { errors.push(`${w}: math must be MOV, ADD, SUB, MUL, DIV, INC or DEC.`); return; }
        const dst = need(o.out, ['word'], w, 'word');
        const a = op === 'INC' || op === 'DEC' ? (dst ? { tag: dst } : null) : operand(o.a, w);
        const b = ['ADD', 'SUB', 'MUL', 'DIV'].includes(op) ? operand(o.b, w) : undefined;
        if (dst && a && b !== null) out.push({ kind: 'math', id: uid('o'), op, out: dst, a, ...(b ? { b } : {}) });
      } else errors.push(`${w}: unknown output (use coil, set, reset, timer, counter, math).`);
    });
    return out;
  };

  const rungs = spec.rungs.map((r, i) => {
    const where = `rungs[${i}]`;
    const logic = r?.logic == null ? null : expr(r.logic, `${where}.logic`);
    const outs = outputsFor(r?.outputs, where);
    const items = logic ? (logic.kind === 'series' ? logic.items : [logic]) : [];
    return rung(items, outs, typeof r?.title === 'string' ? r.title.slice(0, 80) : undefined, typeof r?.comment === 'string' ? r.comment : undefined);
  });

  // Each timer/counter must be driven by exactly one block; a coil by at most one plain OUT.
  const drivers = new Map<string, number>();
  for (const r of rungs) for (const o of r.outputs) {
    const key = o.kind === 'math' ? '' : o.kind === 'coil' && o.mode !== 'out' ? '' : o.tag;
    if (key) drivers.set(key, (drivers.get(key) ?? 0) + 1);
  }
  for (const [id, n] of drivers) if (n > 1) {
    const t = [...tags.values()].find((x) => x.id === id);
    errors.push(`${t?.name ?? id} is driven by ${n} rungs (plain coil/timer/counter must be written once; combine the conditions with "or", or use set/reset).`);
  }
  for (const t of tags.values()) {
    if ((t.kind === 'timer' || t.kind === 'counter') && !drivers.has(t.id)) warnings.push(`${t.name} is used but never started by a ${t.kind} block.`);
  }

  if (errors.length) return { project: null, errors, warnings };
  return {
    project: { version: 1, name: (spec.name || 'Program AI').slice(0, 80), description: spec.description, tags: [...tags.values()], rungs },
    errors, warnings,
  };
}

/** The reverse direction, used for few-shot examples and for "modify this program" requests. */
export function projectToSpec(p: Project): LadderSpec {
  const name = (id: string) => p.tags.find((t) => t.id === id)?.name ?? id;
  const op = (o: Operand | undefined): SpecOperand => (!o ? 0 : 'value' in o ? o.value : name(o.tag));
  const expr = (n: LogicNode): SpecExpr => {
    if (n.kind === 'series') return { and: n.items.map(expr) };
    if (n.kind === 'parallel') return { or: n.branches.map(expr) };
    if (n.kind === 'compare') return { cmp: [op(n.a), n.op, op(n.b)] };
    const t = name(n.tag);
    return n.type === 'NO' ? { no: t } : n.type === 'NC' ? { nc: t } : n.type === 'P' ? { rise: t } : { fall: t };
  };
  return {
    name: p.name,
    description: p.description,
    tags: p.tags.map((t) => ({ name: t.name, kind: t.kind, ...(t.device ? { device: t.device } : {}), ...(t.max ? { max: t.max } : {}), comment: t.comment ?? '' })),
    rungs: p.rungs.map((r) => ({
      title: r.title,
      comment: r.comment,
      logic: r.logic.items.length === 0 ? null : r.logic.items.length === 1 ? expr(r.logic.items[0]) : expr(r.logic),
      outputs: r.outputs.map((o): SpecOut => {
        switch (o.kind) {
          case 'coil': return o.mode === 'out' ? { coil: name(o.tag) } : o.mode === 'set' ? { set: name(o.tag) } : { reset: name(o.tag) };
          case 'timer': return { timer: name(o.tag), type: o.type, seconds: o.presetMs / 1000 };
          case 'counter': return { counter: name(o.tag), type: o.type, preset: o.preset, ...(o.reset ? { reset: name(o.reset) } : {}) };
          case 'math': return { math: o.op, out: name(o.out), ...(o.op !== 'INC' && o.op !== 'DEC' ? { a: op(o.a) } : {}), ...(o.b ? { b: op(o.b) } : {}) };
        }
      }),
    })),
  };
}
