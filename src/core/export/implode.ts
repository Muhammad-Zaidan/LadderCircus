/**
 * PKWARE Data Compression Library "implode" stream, as used by CX-Programmer .cxp files
 * (a .cxp is the .cxt text, imploded). We emit the simplest valid stream: uncoded literals
 * (literal flag 0), 4 KB dictionary (dict bits 6), every byte as a literal, then the end-of-stream code.
 * Any DCL "explode" implementation (including the one inside CX-Programmer) decodes this.
 */

// Length codes from the DCL format: symbol 15 has a 7-bit code; we only need the end marker.
// EOS = length symbol 15 (base 264) + 8 extra bits 0xFF = 519.
const LEN15 = { code: 0b0000000, bits: 7 };

export function implodeLiteral(data: Uint8Array): Uint8Array {
  const out: number[] = [0x00, 0x06];
  let buf = 0, cnt = 0;
  const put = (value: number, n: number) => {
    for (let i = 0; i < n; i++) {
      buf |= ((value >> i) & 1) << cnt;
      if (++cnt === 8) { out.push(buf); buf = 0; cnt = 0; }
    }
  };
  for (const b of data) { put(0, 1); put(b, 8); }
  put(1, 1);
  put(LEN15.code, LEN15.bits);
  put(0xff, 8);
  if (cnt) out.push(buf);
  return new Uint8Array(out);
}
