import { CURATED, EVAL_SET, DATASET, EXAMPLES, SYNTHETIC } from '.';
import { systemPrompt } from '../prompt';
import { retrieve, tokens } from '../retrieve';

const top = (q: string) => retrieve(q, 3).map((e) => e.id.replace(/-\d+$/, ''));

describe('retrieval', () => {
  it.each([
    ['pompa air otomatis pakai pelampung atas bawah', 'tank-level'],
    ['toren air otomatis', 'tank-level'],
    ['star delta 8 detik buat motor pompa 30 kw', 'star-delta'],
    ['wye delta starter with interlock', 'star-delta'],
    ['motor putar kanan kiri', 'fwd-rev'],
    ['pintu otomatis toko pakai sensor orang', 'auto-door'],
    ['lift 3 lantai', 'elevator'],
    ['three floor elevator', 'elevator'],
    ['kontrol suhu oven pakai heater', 'temperature'],
    ['dua pompa gantian', 'lead-lag'],
    ['mesin cuci', 'washer'],
    ['buang produk cacat di conveyor', 'reject'],
    ['5 conveyor nyala berurutan', 'sequential'],
    ['cuci mobil otomatis', 'car-wash'],
    ['kompresor angin pressure switch', 'compressor'],
  ])('%s → %s', (q, want) => {
    expect(top(q)).toContain(want);
  });

  it('never offers evaluation (holdout) programs as examples', () => {
    const hold = new Set(EVAL_SET.map((e) => e.id));
    for (const e of [...CURATED, ...EVAL_SET, ...SYNTHETIC.filter((_, i) => i % 20 === 0)]) for (const p of [...e.prompts.id, ...e.prompts.en]) {
      for (const r of retrieve(p, 3)) expect(hold.has(r.id), `${p} -> ${r.id}`).toBe(false);
    }
    expect(EXAMPLES.length + EVAL_SET.length).toBe(DATASET.length);
  });

  it('normalises Indonesian words and suffixes', () => {
    expect(tokens('Pompanya nyala, lampunya kedip')).toEqual(expect.arrayContaining(['pump', 'lamp', 'blink']));
  });

  it('builds a prompt of reasonable size with the retrieved examples', () => {
    const s = systemPrompt('id', 'pintu garasi otomatis');
    expect(s.length).toBeLessThan(40_000);
    expect(s).toContain('MOTOR_OPEN'); // auto-door example (closest non-holdout)
  });
});
