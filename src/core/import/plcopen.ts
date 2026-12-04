/**
 * PLCopen TC6 XML (Ladder body) → Project.
 * Works backwards from every coil and timer/counter block to the left rail, turning the connection graph
 * into a series/parallel tree. Shared rails (OpenPLC/Beremiz style) are fine: rungs are found by connectivity.
 */
import { contact, newTag, normalizeRoot, parallel, series, uid } from '../model';
import type { LogicNode, OutputEl, Project, Rung, Tag, TagKind } from '../types';
import { find, findAll, kid, kids, parseXml, type XNode } from './xml';

export interface ImportResult { project: Project | null; warnings: string[]; errors: string[] }

type Expr = { t: true } | { t: false; n: LogicNode };
const TRUE: Expr = { t: true };
const andE = (a: Expr, b: Expr): Expr => (a.t ? b : b.t ? a : { t: false, n: series(a.n, b.n) });
const orE = (xs: Expr[]): Expr | null => {
  if (!xs.length) return null;
  if (xs.some((x) => x.t)) return TRUE;
  const ns = xs.map((x) => (x as { n: LogicNode }).n);
  return ns.length === 1 ? { t: false, n: ns[0] } : { t: false, n: parallel(...ns) };
};

/** IEC duration literal → ms (T#1h2m3s4ms, TIME#5s, T#1.5s). */
export function parseTime(s: string): number | null {
  const m = s.trim().match(/^(?:T|TIME)#(.+)$/i);
  if (!m) return null;
  let ms = 0, ok = false;
  for (const [, v, u] of m[1].replace(/_/g, '').matchAll(/([\d.]+)\s*(ms|h|m|s|d)/gi)) {
    ok = true;
    ms += parseFloat(v) * ({ d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1 } as Record<string, number>)[u.toLowerCase()];
  }
  return ok ? Math.round(ms) : null;
}

const typeOf = (v: XNode) => {
  const t = kid(v, 'type');
  const c = t?.children[0];
  if (!c) return 'BOOL';
  return c.name === 'derived' ? (c.attrs.name ?? '').toUpperCase() : c.name.toUpperCase();
};

function guessKind(name: string, type: string, address: string | undefined, section: string): TagKind {
  if (['TON', 'TOF', 'TP'].includes(type)) return 'timer';
  if (['CTU', 'CTD', 'CTUD'].includes(type)) return 'counter';
  if (type !== 'BOOL') return 'word';
  if (address) {
    if (/^%I/i.test(address)) return 'input';
    if (/^%Q/i.test(address)) return 'output';
    return 'memory';
  }
  if (section === 'inputVars') return 'input';
  if (section === 'outputVars') return 'output';
  if (/^(in(put)?_?|i_|x\d|s\d|pb|start|stop|sw|btn|button|ls|sensor|limit)/i.test(name)) return 'input';
  if (/^(out(put)?_?|q_|y\d|lamp|led|light|motor|km|h_|valve|pump|fan|buzzer|alarm)/i.test(name)) return 'output';
  return 'memory';
}

export function importPlcopen(xml: string, fallbackName = 'Import'): ImportResult {
  const warnings: string[] = [], errors: string[] = [];
  let root: XNode;
  try { root = parseXml(xml); } catch (e) { return { project: null, warnings, errors: [`Not valid XML: ${(e as Error).message}`] }; }
  const pous = findAll(root, 'pou').filter((p) => find(p, 'LD'));
  if (!pous.length) return { project: null, warnings, errors: ['No POU with a Ladder (LD) body was found.'] };
  if (pous.length > 1) warnings.push(`File has ${pous.length} ladder POUs; imported "${pous[0].attrs.name}".`);
  const pou = pous[0];
  const ld = find(pou, 'LD')!;

  // ---- variables (POU interface + global variables)
  const tags = new Map<string, Tag>(); // by upper-case name
  const pt = new Map<string, number>();
  const addVar = (v: XNode, section: string) => {
    const name = v.attrs.name;
    if (!name || tags.has(name.toUpperCase())) return;
    const type = typeOf(v);
    const kind = guessKind(name, type, v.attrs.address, section);
    const doc = find(v, 'documentation');
    const comment = doc ? (find(doc, 'xhtml')?.text ?? doc.text).trim() : undefined;
    const t = newTag(kind, name, comment || undefined);
    if (kind === 'input') t.device = 'pushbutton';
    tags.set(name.toUpperCase(), t);
    const init = find(v, 'initialValue');
    const sv = init && find(init, 'simpleValue')?.attrs.value;
    if (kind === 'timer' && sv) { const ms = parseTime(sv); if (ms) pt.set(name.toUpperCase(), ms); }
  };
  const iface = kid(pou, 'interface');
  for (const sec of iface?.children ?? []) for (const v of kids(sec, 'variable')) addVar(v, sec.name);
  for (const g of findAll(root, 'globalVars')) for (const v of kids(g, 'variable')) addVar(v, 'globalVars');
  const tagFor = (raw: string, use: 'contact' | 'coil' | 'block', blockType?: string): Tag => {
    const name = raw.trim();
    const key = name.toUpperCase();
    let t = tags.get(key);
    if (!t) {
      const kind: TagKind = use === 'block' ? (/^CT/.test(blockType ?? '') ? 'counter' : 'timer') : use === 'coil' ? 'output' : guessKind(name, 'BOOL', undefined, '');
      t = newTag(kind, name.replace(/[^\w]/g, '_'));
      if (kind === 'input') t.device = 'pushbutton';
      tags.set(key, t);
      warnings.push(`Variable ${name} was not declared; added as ${kind}.`);
    }
    return t;
  };

  // ---- graph
  const els = new Map<string, XNode>();
  for (const e of ld.children) if (e.attrs.localId) els.set(e.attrs.localId, e);
  const conns = (cp: XNode | undefined) => kids(cp, 'connection').map((c) => ({ ref: c.attrs.refLocalId, param: c.attrs.formalParameter }));
  // IEC names the counter reset R; CODESYS/Machine Expert call it RESET
  const ALIASES: Record<string, string[]> = { R: ['R', 'RESET'], LD: ['LD', 'LOAD'] };
  const blockInput = (b: XNode, p: string) => kids(kid(b, 'inputVariables'), 'variable').find((v) => (ALIASES[p] ?? [p]).includes((v.attrs.formalParameter ?? '').toUpperCase()));

  const exprOut = (id: string, param: string | undefined, depth: number): Expr | null => {
    if (depth > 200) throw new Error('Feedback loop in ladder graph');
    const e = els.get(id);
    if (!e) return null;
    switch (e.name) {
      case 'leftPowerRail': return TRUE;
      case 'contact': {
        const v = (kid(e, 'variable')?.text ?? '').trim();
        const inE = exprIn(kid(e, 'connectionPointIn'), depth);
        if (!inE) return null;
        const neg = e.attrs.negated === 'true';
        const edge = e.attrs.edge;
        if (neg && edge && edge !== 'none') { warnings.push(`Negated edge contact on ${v} imported as a plain edge.`); }
        const dot = v.match(/^(.+)\.(Q|DONE)$/i);
        const t = dot ? tagFor(dot[1], 'block') : tagFor(v, 'contact');
        const type = edge === 'rising' ? 'P' : edge === 'falling' ? 'N' : neg ? 'NC' : 'NO';
        return andE(inE, { t: false, n: contact(t.id, type) });
      }
      case 'coil': return exprIn(kid(e, 'connectionPointIn'), depth);
      case 'block': {
        const type = (e.attrs.typeName ?? '').toUpperCase();
        if (['TON', 'TOF', 'TP', 'CTU', 'CTD'].includes(type) && (!param || /^Q/i.test(param))) {
          const t = tagFor(e.attrs.instanceName ?? `${type}_${id}`, 'block', type);
          return { t: false, n: contact(t.id, 'NO') };
        }
        throw new Error(`Block ${type} output ${param ?? ''} is not supported in ladder import`);
      }
      default:
        throw new Error(`Element <${e.name}> is not supported in ladder import`);
    }
  };
  const exprIn = (cp: XNode | undefined, depth: number): Expr | null => {
    const parts = conns(cp).map((c) => exprOut(c.ref, c.param, depth + 1)).filter((x): x is Expr => !!x);
    return orE(parts);
  };

  // ---- outputs, ordered top to bottom
  const outputs: { y: number; key: string; logic: Expr; out: OutputEl; extra?: Rung }[] = [];
  const posY = (e: XNode) => parseFloat(kid(e, 'position')?.attrs.y ?? '0');
  const keyOf = (x: Expr) => (x.t ? 'TRUE' : JSON.stringify(x.n, (k, v) => (k === 'id' ? undefined : v)));
  for (const e of ld.children) {
    try {
      if (e.name === 'coil') {
        const v = (kid(e, 'variable')?.text ?? '').trim();
        const logic = exprIn(kid(e, 'connectionPointIn'), 0);
        if (!logic) { warnings.push(`Coil ${v} is not connected; skipped.`); continue; }
        if (e.attrs.negated === 'true') { warnings.push(`Negated coil ${v} is not supported; skipped.`); continue; }
        const t = tagFor(v, 'coil');
        if (t.kind === 'input') { t.kind = 'output'; delete t.device; }
        const mode = e.attrs.storage === 'set' ? 'set' : e.attrs.storage === 'reset' ? 'reset' : 'out';
        outputs.push({ y: posY(e), key: keyOf(logic), logic, out: { kind: 'coil', id: uid('o'), tag: t.id, mode } });
      } else if (e.name === 'block') {
        const type = (e.attrs.typeName ?? '').toUpperCase();
        if (!['TON', 'TOF', 'TP', 'CTU', 'CTD'].includes(type)) { warnings.push(`Block ${type} is not supported in ladder import; skipped.`); continue; }
        const inst = e.attrs.instanceName ?? `${type}_${e.attrs.localId}`;
        const t = tagFor(inst, 'block', type);
        const first = blockInput(e, type.startsWith('CT') ? (type === 'CTD' ? 'CD' : 'CU') : 'IN');
        const logic = exprIn(kid(first, 'connectionPointIn'), 0);
        if (!logic) { warnings.push(`${type} ${inst} has no input connection; skipped.`); continue; }
        const literal = (p: string) => {
          const v = blockInput(e, p);
          const c = conns(kid(v, 'connectionPointIn'))[0];
          const src = c && els.get(c.ref);
          return src && src.name === 'inVariable' ? (kid(src, 'expression')?.text ?? '').trim() : undefined;
        };
        if (type.startsWith('T')) {
          const lit = literal('PT');
          let ms = lit ? parseTime(lit) : null;
          if (ms == null && lit && pt.has(lit.toUpperCase())) ms = pt.get(lit.toUpperCase())!;
          if (ms == null) { ms = 1000; warnings.push(`Timer ${inst}: preset not found, set to 1 s.`); }
          outputs.push({ y: posY(e), key: keyOf(logic), logic, out: { kind: 'timer', id: uid('o'), tag: t.id, type: type as 'TON', presetMs: ms } });
        } else {
          const pv = parseInt(literal('PV') ?? '', 10);
          const rName = literal(type === 'CTD' ? 'LD' : 'R');
          let reset: string | undefined;
          if (rName && !/^(FALSE|0)$/i.test(rName)) {
            const dot = rName.match(/^(.+)\.(Q|DONE)$/i);
            reset = (dot ? tagFor(dot[1], 'block') : tagFor(rName, 'contact')).id;
          }
          else {
            const rv = blockInput(e, type === 'CTD' ? 'LD' : 'R');
            const rl = rv && exprIn(kid(rv, 'connectionPointIn'), 0);
            if (rl && !rl.t) {
              const helper = newTag('memory', `${inst}_RESET`);
              tags.set(helper.name.toUpperCase(), helper);
              reset = helper.id;
              outputs.push({ y: posY(e) - 0.5, key: keyOf(rl), logic: rl, out: { kind: 'coil', id: uid('o'), tag: helper.id, mode: 'out' } });
            }
          }
          if (!(pv > 0)) warnings.push(`Counter ${inst}: preset not found, set to 1.`);
          outputs.push({ y: posY(e), key: keyOf(logic) + '#ctr', logic, out: { kind: 'counter', id: uid('o'), tag: t.id, type: type as 'CTU', preset: pv > 0 ? pv : 1, reset } });
        }
      }
    } catch (err) {
      warnings.push((err as Error).message);
    }
  }
  if (!outputs.length) return { project: null, warnings, errors: [...errors, 'No coils or timer/counter blocks could be imported.'] };

  // Scan order matters: keep the top-to-bottom order, and only merge neighbouring outputs that share the same logic.
  outputs.sort((a, b) => a.y - b.y);
  const rungs: Rung[] = [];
  let lastKey = '';
  for (const o of outputs) {
    if (!rungs.length || o.key !== lastKey) {
      const items = o.logic.t ? [] : o.logic.n.kind === 'series' ? o.logic.n.items : [o.logic.n];
      rungs.push({ id: uid('r'), logic: normalizeRoot(series(...items)), outputs: [] });
      lastKey = o.key;
    }
    rungs[rungs.length - 1].outputs.push(o.out);
  }
  const used = new Set<string>();
  const mark = (n: LogicNode) => { if (n.kind === 'contact') used.add(n.tag); if (n.kind === 'series') n.items.forEach(mark); if (n.kind === 'parallel') n.branches.forEach(mark); };
  for (const r of rungs) { mark(r.logic); for (const o of r.outputs) { if (o.kind !== 'math') used.add(o.tag); if (o.kind === 'counter' && o.reset) used.add(o.reset); } }
  const name = (pou.attrs.name && pou.attrs.name !== 'Main' ? pou.attrs.name : find(root, 'contentHeader')?.attrs.name) || fallbackName;
  return { project: { version: 1, name, tags: [...tags.values()].filter((t) => used.has(t.id)), rungs }, warnings, errors };
}
