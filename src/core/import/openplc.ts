/**
 * OpenPLC Editor v4 ladder file (pous/programs/*.ld: an ST-style VAR header followed by a JSON rung graph) → Project.
 * Semantics follow IEC 61131-3: a function's ENO only says the function ran; its result is on OUT.
 */
import { contact, newTag, normalizeRoot, parallel, series, uid } from '../model';
import type { CompareOp, LogicNode, MathOp, Operand, OutputEl, Rung, Tag, TagKind } from '../types';
import { parseTime, type ImportResult } from './plcopen';

type Expr = { t: true } | { t: false; n: LogicNode };
const TRUE: Expr = { t: true };
const andE = (a: Expr, b: Expr): Expr => (a.t ? b : b.t ? a : { t: false, n: series(a.n, b.n) });
const orE = (xs: Expr[]): Expr | null => {
  if (!xs.length) return null;
  if (xs.some((x) => x.t)) return TRUE;
  const ns = xs.map((x) => (x as { n: LogicNode }).n);
  return ns.length === 1 ? { t: false, n: ns[0] } : { t: false, n: parallel(...ns) };
};

interface V4Node { id: string; type: string; position?: { x: number; y: number }; data: { variant?: unknown; variable?: { name?: string } } }
interface V4Edge { source: string; target: string; sourceHandle?: string; targetHandle?: string }
interface V4Rung { comment?: string; nodes: V4Node[]; edges: V4Edge[] }

const CMP: Record<string, CompareOp> = { GT: '>', GE: '>=', LT: '<', LE: '<=', EQ: '=', NE: '<>' };
const MATH: Record<string, MathOp> = { ADD: 'ADD', SUB: 'SUB', MUL: 'MUL', DIV: 'DIV', MOVE: 'MOV' };

export function importOpenplcV4(src: string, fallbackName = 'OpenPLC'): ImportResult {
  const warnings: string[] = [], errors: string[] = [];
  const at = src.search(/^\{/m);
  if (at < 0) return { project: null, warnings, errors: ['No ladder JSON found in this OpenPLC file.'] };
  let doc: { name?: string; rungs?: V4Rung[] };
  try {
    // the JSON is followed by END_PROGRAM, so only read the first JSON value
    let depth = 0, end = at, inStr = false;
    for (let i = at; i < src.length; i++) {
      const c = src[i];
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { end = i + 1; break; }
    }
    doc = JSON.parse(src.slice(at, end));
  } catch (e) { return { project: null, warnings, errors: [`Ladder JSON could not be read: ${(e as Error).message}`] }; }
  if (!Array.isArray(doc.rungs)) return { project: null, warnings, errors: ['The file has no rungs.'] };

  // ---- VAR header
  const tags = new Map<string, Tag>();
  const timeVars = new Map<string, number>();
  const header = src.slice(0, at);
  for (const m of header.matchAll(/^\s*(\w+)\s*:\s*(\w+)(?:\s+AT\s+(%\S+?))?\s*(?::=\s*([^;]+))?;/gim)) {
    const [, name, typeRaw, addr, init] = m;
    const type = typeRaw.toUpperCase();
    if (type === 'R_TRIG' || type === 'F_TRIG') continue;
    if (type === 'TIME') { const ms = init ? parseTime(init) : null; if (ms) timeVars.set(name.toUpperCase(), ms); continue; }
    const kind: TagKind = ['TON', 'TOF', 'TP'].includes(type) ? 'timer' : ['CTU', 'CTD'].includes(type) ? 'counter'
      : type !== 'BOOL' ? 'word' : addr && /^%I/i.test(addr) ? 'input' : addr && /^%Q/i.test(addr) ? 'output' : 'memory';
    const t = newTag(kind, name);
    if (kind === 'input') t.device = 'pushbutton';
    tags.set(name.toUpperCase(), t);
  }
  const tagFor = (name: string, kind: TagKind): Tag => {
    let t = tags.get(name.toUpperCase());
    if (!t) { t = newTag(kind, name); if (kind === 'input') t.device = 'pushbutton'; tags.set(name.toUpperCase(), t); warnings.push(`Variable ${name} was not declared; added as ${kind}.`); }
    return t;
  };

  const rungs: Rung[] = [];
  let helperN = 0;
  const called = new Set<string>(); // a timer/counter instance drawn twice is still one call per scan
  doc.rungs.forEach((r, ri) => {
    const nodes = new Map(r.nodes.map((n) => [n.id, n]));
    const into = (id: string, handle?: string) => r.edges.filter((e) => e.target === id && (handle === undefined || (e.targetHandle ?? '').toUpperCase() === handle.toUpperCase()));
    const blockName = (n: V4Node) => (typeof n.data.variant === 'object' && n.data.variant ? String((n.data.variant as { name?: string }).name ?? '').toUpperCase() : '');
    const varName = (n: V4Node) => (n.data.variable?.name ?? '').trim();
    /** literal or variable feeding a block pin */
    const pinValue = (id: string, pin: string): string | undefined => {
      const e = into(id, pin)[0];
      const n = e && nodes.get(e.source);
      return n && n.type === 'variable' ? varName(n) : undefined;
    };
    const operand = (v: string | undefined): Operand | null => {
      if (v === undefined || v === '') return null;
      if (/^-?\d+$/.test(v)) return { value: parseInt(v, 10) };
      return { tag: tagFor(v, 'word').id };
    };
    const extra: { y: number; logic: Expr; out: OutputEl }[] = [];

    const exprIn = (id: string, handle: string | undefined, depth: number): Expr | null =>
      orE(into(id, handle).map((e) => exprOut(e.source, e.sourceHandle, depth + 1)).filter((x): x is Expr => !!x));
    const exprOut = (id: string, handle: string | undefined, depth: number): Expr | null => {
      if (depth > 200) throw new Error('Feedback loop in ladder graph');
      const n = nodes.get(id);
      if (!n) return null;
      const variant = typeof n.data.variant === 'string' ? n.data.variant : '';
      switch (n.type) {
        case 'powerRail': return variant === 'left' ? TRUE : null;
        case 'parallel': return exprIn(id, undefined, depth);
        case 'contact': {
          const inE = exprIn(id, 'input', depth);
          if (!inE) return null;
          const t = tagFor(varName(n), 'input');
          const type = variant === 'negated' ? 'NC' : /rising/i.test(variant) ? 'P' : /falling/i.test(variant) ? 'N' : 'NO';
          return andE(inE, { t: false, n: contact(t.id, type) });
        }
        case 'coil': return exprIn(id, 'input', depth);
        case 'block': {
          const b = blockName(n);
          const h = (handle ?? '').toUpperCase();
          if (['TON', 'TOF', 'TP', 'CTU', 'CTD'].includes(b) && h === 'Q') return { t: false, n: contact(tagFor(varName(n), b.startsWith('T') ? 'timer' : 'counter').id, 'NO') };
          if ((b === 'R_TRIG' || b === 'F_TRIG') && h === 'Q') {
            const clk = exprIn(id, 'CLK', depth);
            if (!clk) return null;
            const edge = b === 'R_TRIG' ? 'P' : 'N';
            if (!clk.t && clk.n.kind === 'contact' && clk.n.type === 'NO') return { t: false, n: contact(clk.n.tag, edge) };
            const helper = newTag('memory', `${varName(n) || b}_CLK${++helperN}`);
            tags.set(helper.name.toUpperCase(), helper);
            extra.push({ y: -1, logic: clk, out: { kind: 'coil', id: uid('o'), tag: helper.id, mode: 'out' } });
            return { t: false, n: contact(helper.id, edge) };
          }
          if (CMP[b] && h === 'OUT') {
            const en = into(id, 'EN').length ? exprIn(id, 'EN', depth) : TRUE;
            const a = operand(pinValue(id, 'IN1')), c = operand(pinValue(id, 'IN2'));
            if (!en || !a || !c) throw new Error(`${b} block is missing an input`);
            return andE(en, { t: false, n: { kind: 'compare', id: uid('k'), op: CMP[b], a, b: c } });
          }
          if (h === 'ENO') return into(id, 'EN').length ? exprIn(id, 'EN', depth) : TRUE; // ENO = EN (function ran)
          throw new Error(`Output ${h} of block ${b} is not supported`);
        }
        default:
          throw new Error(`Node type ${n.type} is not supported`);
      }
    };

    const outs: { y: number; logic: Expr; out: OutputEl }[] = [];
    for (const n of r.nodes) {
      try {
        const y = (n.position?.y ?? 0) + (n.position?.x ?? 0) / 1e4;
        if (n.type === 'coil') {
          const logic = exprIn(n.id, 'input', 0);
          if (!logic) continue;
          const v = typeof n.data.variant === 'string' ? n.data.variant : 'default';
          if (v === 'negated') { warnings.push(`Negated coil ${varName(n)} is not supported; skipped.`); continue; }
          const t = tagFor(varName(n), 'output');
          if (t.kind === 'input') { t.kind = 'output'; delete t.device; }
          outs.push({ y, logic, out: { kind: 'coil', id: uid('o'), tag: t.id, mode: v === 'set' ? 'set' : v === 'reset' ? 'reset' : 'out' } });
        } else if (n.type === 'block') {
          const b = blockName(n);
          if (['TON', 'TOF', 'TP', 'CTU', 'CTD'].includes(b)) {
            const inst = varName(n).toUpperCase();
            if (called.has(inst)) { warnings.push(`${varName(n)} appears more than once; only the first call is kept.`); continue; }
            called.add(inst);
          }
          if (['TON', 'TOF', 'TP'].includes(b)) {
            const logic = exprIn(n.id, 'IN', 0);
            if (!logic) continue;
            const ptRaw = pinValue(n.id, 'PT') ?? '';
            let ms = parseTime(ptRaw) ?? timeVars.get(ptRaw.toUpperCase()) ?? null;
            if (ms == null) { ms = 1000; warnings.push(`Timer ${varName(n)}: preset "${ptRaw}" is not a constant; set to 1 s.`); }
            outs.push({ y, logic, out: { kind: 'timer', id: uid('o'), tag: tagFor(varName(n), 'timer').id, type: b as 'TON', presetMs: ms } });
          } else if (b === 'CTU' || b === 'CTD') {
            const logic = exprIn(n.id, b === 'CTU' ? 'CU' : 'CD', 0);
            if (!logic) continue;
            const pv = parseInt(pinValue(n.id, 'PV') ?? '', 10);
            const rv = pinValue(n.id, b === 'CTU' ? 'R' : 'LD');
            const reset = rv && !/^(FALSE|0)$/i.test(rv) ? tagFor(rv, 'input').id : undefined;
            if (!(pv > 0)) warnings.push(`Counter ${varName(n)}: preset not found, set to 1.`);
            outs.push({ y, logic, out: { kind: 'counter', id: uid('o'), tag: tagFor(varName(n), 'counter').id, type: b as 'CTU', preset: pv > 0 ? pv : 1, reset } });
          } else if (MATH[b]) {
            const en = into(n.id, 'EN').length ? exprIn(n.id, 'EN', 0) : TRUE;
            const oe = r.edges.find((e) => e.source === n.id && (e.sourceHandle ?? '').toUpperCase() === 'OUT');
            const dstNode = oe && nodes.get(oe.target);
            const dst = dstNode && varName(dstNode);
            if (!en || !dst) continue;
            if (b === 'MOVE' && parseTime(pinValue(n.id, 'IN') ?? '') != null) { warnings.push(`MOVE of a TIME value into ${dst} (dynamic timer preset) is not supported; skipped.`); continue; }
            const a = operand(pinValue(n.id, b === 'MOVE' ? 'IN' : 'IN1'));
            const c = b === 'MOVE' ? undefined : operand(pinValue(n.id, 'IN2'));
            if (!a || (b !== 'MOVE' && !c)) throw new Error(`${b} block is missing an input`);
            const out = tagFor(dst, 'word');
            // x := x + 1 is an increment
            const op: MathOp = MATH[b] === 'ADD' && 'tag' in a && a.tag === out.id && c && 'value' in c && c.value === 1 ? 'INC' : MATH[b];
            outs.push({ y, logic: en, out: { kind: 'math', id: uid('o'), op, out: out.id, a, ...(c && op !== 'INC' ? { b: c } : {}) } });
          }
        }
      } catch (err) {
        warnings.push(`Rung ${ri + 1}: ${(err as Error).message}`);
      }
    }
    const all = [...extra, ...outs].sort((a, b) => a.y - b.y);
    for (const o of all) {
      const items = o.logic.t ? [] : o.logic.n.kind === 'series' ? o.logic.n.items : [o.logic.n];
      rungs.push({ id: uid('r'), title: all.length === 1 && r.comment ? r.comment.slice(0, 60) : undefined, comment: r.comment || undefined, logic: normalizeRoot(series(...items)), outputs: [o.out] });
    }
  });
  if (!rungs.length) return { project: null, warnings, errors: ['No coils or blocks could be imported.'] };
  const used = new Set<string>();
  const mark = (n: LogicNode): void => {
    if (n.kind === 'contact') used.add(n.tag);
    else if (n.kind === 'series') n.items.forEach(mark);
    else if (n.kind === 'parallel') n.branches.forEach(mark);
    else if (n.kind === 'compare') { if ('tag' in n.a) used.add(n.a.tag); if ('tag' in n.b) used.add(n.b.tag); }
  };
  for (const r of rungs) {
    mark(r.logic);
    for (const o of r.outputs) {
      if (o.kind === 'math') { used.add(o.out); if ('tag' in o.a) used.add(o.a.tag); if (o.b && 'tag' in o.b) used.add(o.b.tag); }
      else used.add(o.tag);
      if (o.kind === 'counter' && o.reset) used.add(o.reset);
    }
  }
  return { project: { version: 1, name: doc.name && doc.name !== 'main' ? doc.name : fallbackName, tags: [...tags.values()].filter((t) => used.has(t.id)), rungs }, warnings, errors };
}
