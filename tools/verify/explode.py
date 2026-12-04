"""PKWARE DCL explode (decompress) — independent implementation used to verify .cxp files.
Follows the public description of the format (same tables as zlib's contrib/blast)."""
import sys

MAXBITS = 13
LITLEN = [11,124,8,7,28,7,188,13,76,4,10,8,12,10,12,10,8,23,8,9,7,6,7,8,7,6,55,8,23,24,12,11,7,9,11,12,6,7,22,5,
          7,24,6,11,9,6,7,22,7,11,38,7,9,8,25,11,8,11,9,12,8,12,5,38,5,38,5,11,7,5,6,21,6,10,53,8,7,24,10,27,
          44,253,253,253,252,252,252,13,12,45,12,45,12,61,12,45,44,173]
LENLEN = [2,35,36,53,38,23]
DISTLEN = [2,20,53,230,247,151,248]
BASE = [3,2,4,5,6,7,8,9,10,12,16,24,40,72,136,264]
EXTRA = [0,0,0,0,0,0,0,0,1,2,3,4,5,6,7,8]

def table(rep):
    lengths = []
    for b in rep: lengths += [b & 15] * ((b >> 4) + 1)
    count = [0] * (MAXBITS + 1)
    for l in lengths: count[l] += 1
    offs = [0] * (MAXBITS + 1)
    for l in range(1, MAXBITS): offs[l + 1] = offs[l] + count[l]
    sym = [0] * len(lengths)
    for s, l in enumerate(lengths):
        if l: sym[offs[l]] = s; offs[l] += 1
    return count, sym

class Bits:
    def __init__(s, d): s.d, s.i, s.buf, s.cnt = d, 0, 0, 0
    def get(s, n):
        while s.cnt < n:
            if s.i >= len(s.d): raise EOFError('truncated stream')
            s.buf |= s.d[s.i] << s.cnt; s.i += 1; s.cnt += 8
        v = s.buf & ((1 << n) - 1); s.buf >>= n; s.cnt -= n; return v

def decode(b, t):
    count, sym = t
    code = first = index = 0
    for l in range(1, MAXBITS + 1):
        code |= b.get(1) ^ 1
        c = count[l]
        if code < first + c: return sym[index + code - first]
        index += c; first = (first + c) << 1; code <<= 1
    raise ValueError('bad code')

def explode(data):
    b = Bits(data)
    lit, dictb = b.get(8), b.get(8)
    assert lit in (0, 1) and 4 <= dictb <= 6, 'bad header'
    lt, ln, dt = table(LITLEN), table(LENLEN), table(DISTLEN)
    out = bytearray()
    while True:
        if b.get(1):
            s = decode(b, ln); length = BASE[s] + b.get(EXTRA[s])
            if length == 519: return bytes(out)
            sh = 2 if length == 2 else dictb
            dist = (decode(b, dt) << sh) + b.get(sh) + 1
            for _ in range(length): out.append(out[-dist])
        else:
            out.append(decode(b, lt) if lit else b.get(8))

if __name__ == '__main__':
    sys.stdout.buffer.write(explode(open(sys.argv[1], 'rb').read()))
