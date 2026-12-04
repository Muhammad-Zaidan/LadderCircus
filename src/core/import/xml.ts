/** Minimal XML reader (elements, attributes, text). Enough for PLCopen files; no DTDs, no namespaces processing. */
export interface XNode { name: string; attrs: Record<string, string>; children: XNode[]; text: string }

const ENT: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);

export function parseXml(src: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XNode[] = [root];
  let i = 0;
  const s = src.replace(/^﻿/, '');
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) stack[stack.length - 1].text += decode(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { i = s.indexOf('-->', lt) + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); stack[stack.length - 1].text += s.slice(lt + 9, e); i = e + 3; continue; }
    if (s.startsWith('<?', lt) || s.startsWith('<!', lt)) { i = s.indexOf('>', lt) + 1; continue; }
    const gt = s.indexOf('>', lt);
    if (gt < 0) throw new Error('Unclosed tag');
    const body = s.slice(lt + 1, gt);
    if (body[0] === '/') {
      const name = body.slice(1).trim().replace(/^\w+:/, '');
      const top = stack.pop();
      if (!top || top.name !== name) throw new Error(`Mismatched </${name}>`);
    } else {
      const self = body.endsWith('/');
      const inner = self ? body.slice(0, -1) : body;
      const m = inner.match(/^\s*([^\s/>]+)/);
      if (!m) throw new Error('Bad tag');
      const node: XNode = { name: m[1].replace(/^\w+:/, ''), attrs: {}, children: [], text: '' };
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a: RegExpExecArray | null;
      while ((a = re.exec(inner.slice(m[0].length)))) node.attrs[a[1].replace(/^\w+:/, '')] = decode(a[3] ?? a[4] ?? '');
      stack[stack.length - 1].children.push(node);
      if (!self) stack.push(node);
    }
    i = gt + 1;
  }
  if (stack.length !== 1) throw new Error(`Unclosed <${stack[stack.length - 1].name}>`);
  return root;
}

export const kids = (n: XNode | undefined, name: string) => (n ? n.children.filter((c) => c.name === name) : []);
export const kid = (n: XNode | undefined, name: string) => n?.children.find((c) => c.name === name);
export function find(n: XNode, name: string): XNode | undefined {
  if (n.name === name) return n;
  for (const c of n.children) { const f = find(c, name); if (f) return f; }
  return undefined;
}
export function findAll(n: XNode, name: string, out: XNode[] = []): XNode[] {
  if (n.name === name) out.push(n);
  for (const c of n.children) findAll(c, name, out);
  return out;
}
