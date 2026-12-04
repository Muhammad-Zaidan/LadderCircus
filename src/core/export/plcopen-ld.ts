import type { LogicNode, Project } from '../types';
import { Ctx, rootNode, xmlEscape } from './common';

/**
 * PLCopen TC6 (v2.01) Ladder body. Every rung becomes its own left rail → contacts → coils/blocks → right rail
 * network; parallel branches are expressed the PLCopen way, as several <connection>s into one connectionPointIn.
 * Returns null when the program uses compare/math, which PLCopen LD can only express as FBD blocks;
 * the caller then falls back to an ST body.
 */
export function plcopenLD(p: Project, c: Ctx): string | null {
  const hasData = p.rungs.some((r) => r.outputs.some((o) => o.kind === 'math') || JSON.stringify(r.logic).includes('"compare"'));
  if (hasData) return null;
  let id = 0;
  const out: string[] = [];
  const X0 = 40, DX = 70, ROWH = 50;
  let y0 = 20;
  type Ref = { id: number; param?: string };
  const conns = (ins: Ref[]) => ins.map((r) => `<connection refLocalId="${r.id}"${r.param !== undefined ? ` formalParameter="${r.param}"` : ''}/>`).join('');
  const bitVar = (tagId: string) => {
    const k = c.kind(tagId);
    return k === 'timer' || k === 'counter' ? `${c.a(tagId)}.Q` : c.a(tagId);
  };
  const size = (n: LogicNode): { w: number; h: number } => {
    if (n.kind === 'series') { const s = n.items.map(size); return { w: s.reduce((a, b) => a + b.w, 0), h: Math.max(1, ...s.map((x) => x.h)) }; }
    if (n.kind === 'parallel') { const s = n.branches.map(size); return { w: Math.max(...s.map((x) => x.w)), h: s.reduce((a, b) => a + b.h, 0) }; }
    return { w: 1, h: 1 };
  };

  for (const r of p.rungs) {
    const root = rootNode(r.logic);
    const sz = root ? size(root) : { w: 0, h: 1 };
    const rows = Math.max(sz.h, r.outputs.length, 1);
    const left = ++id;
    out.push(`<leftPowerRail localId="${left}" height="${rows * ROWH}" width="3"><position x="${X0 - 20}" y="${y0}"/><connectionPointOut formalParameter=""><relPosition x="3" y="${ROWH / 2}"/></connectionPointOut></leftPowerRail>`);
    const compile = (n: LogicNode, ins: Ref[], col: number, row: number): Ref[] => {
      if (n.kind === 'series') {
        let cur = ins; let cc = col;
        for (const it of n.items) { cur = compile(it, cur, cc, row); cc += size(it).w; }
        return cur;
      }
      if (n.kind === 'parallel') {
        const res: Ref[] = []; let rr = row;
        for (const b of n.branches) { res.push(...compile(b, ins, col, rr)); rr += size(b).h; }
        return res;
      }
      if (n.kind !== 'contact') throw new Error('compare not supported in LD body');
      const me = ++id;
      const edge = n.type === 'P' ? ' edge="rising"' : n.type === 'N' ? ' edge="falling"' : '';
      out.push(`<contact localId="${me}" height="15" width="21" negated="${n.type === 'NC'}"${edge}><position x="${X0 + col * DX}" y="${y0 + row * ROWH + 15}"/><connectionPointIn><relPosition x="0" y="8"/>${conns(ins)}</connectionPointIn><connectionPointOut><relPosition x="21" y="8"/></connectionPointOut><variable>${xmlEscape(bitVar(n.tag))}</variable></contact>`);
      return [{ id: me }];
    };
    const logicOut = root ? compile(root, [{ id: left }], 0, 0) : [{ id: left }];
    const outX = X0 + Math.max(sz.w, 1) * DX + 30;
    const rightIns: Ref[] = [];
    r.outputs.forEach((o, i) => {
      const yy = y0 + i * ROWH + 15;
      if (o.kind === 'coil') {
        const me = ++id;
        const st = o.mode === 'set' ? ' storage="set"' : o.mode === 'reset' ? ' storage="reset"' : '';
        out.push(`<coil localId="${me}" height="15" width="21" negated="false"${st}><position x="${outX}" y="${yy}"/><connectionPointIn><relPosition x="0" y="8"/>${conns(logicOut)}</connectionPointIn><connectionPointOut><relPosition x="21" y="8"/></connectionPointOut><variable>${xmlEscape(c.a(o.tag))}</variable></coil>`);
        rightIns.push({ id: me });
      } else if (o.kind === 'timer' || o.kind === 'counter') {
        const inst = c.a(o.tag);
        const blk = ++id;
        const pv = ++id;
        const isT = o.kind === 'timer';
        out.push(`<inVariable localId="${pv}" height="20" width="80" negated="false"><position x="${outX - 90}" y="${yy + 30}"/><connectionPointOut><relPosition x="80" y="10"/></connectionPointOut><expression>${isT ? `T#${o.presetMs}ms` : o.preset}</expression></inVariable>`);
        let rst = '';
        if (!isT) {
          const rv = ++id;
          const rstName = o.kind === 'counter' && o.reset ? bitVar(o.reset) : 'FALSE';
          out.push(`<inVariable localId="${rv}" height="20" width="80" negated="false"><position x="${outX - 90}" y="${yy + 55}"/><connectionPointOut><relPosition x="80" y="10"/></connectionPointOut><expression>${xmlEscape(rstName)}</expression></inVariable>`);
          rst = `<variable formalParameter="${o.type === 'CTU' ? 'RESET' : 'LOAD'}"><connectionPointIn><relPosition x="0" y="50"/><connection refLocalId="${rv}"/></connectionPointIn></variable>`;
        }
        const type = isT ? o.type : o.type;
        const first = isT ? 'IN' : o.type === 'CTU' ? 'CU' : 'CD';
        const outs = isT ? ['Q', 'ET'] : ['Q', 'CV'];
        out.push(`<block localId="${blk}" typeName="${type}" instanceName="${xmlEscape(inst)}" height="80" width="60"><position x="${outX}" y="${yy}"/><inputVariables><variable formalParameter="${first}"><connectionPointIn><relPosition x="0" y="10"/>${conns(logicOut)}</connectionPointIn></variable>${rst}<variable formalParameter="${isT ? 'PT' : 'PV'}"><connectionPointIn><relPosition x="0" y="${isT ? 30 : 70}"/><connection refLocalId="${pv}"/></connectionPointIn></variable></inputVariables><inOutVariables/><outputVariables>${outs.map((q, k) => `<variable formalParameter="${q}"><connectionPointOut><relPosition x="60" y="${10 + k * 20}"/></connectionPointOut></variable>`).join('')}</outputVariables></block>`);
        rightIns.push({ id: blk, param: 'Q' });
      }
    });
    const right = ++id;
    out.push(`<rightPowerRail localId="${right}" height="${rows * ROWH}" width="3"><position x="${outX + 120}" y="${y0}"/><connectionPointIn><relPosition x="0" y="${ROWH / 2}"/>${conns(rightIns.length ? rightIns : logicOut)}</connectionPointIn></rightPowerRail>`);
    y0 += rows * ROWH + 40;
  }
  return out.join('\n');
}
