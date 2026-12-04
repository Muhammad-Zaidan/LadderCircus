import { EXAMPLES, type DatasetEntry } from './dataset';

/**
 * Picks the verified dataset programs most similar to a request (BM25 over bilingual, normalised words),
 * so a general-purpose model sees worked examples of the very kind of machine it is asked for.
 */

// Indonesian (and common variants) → one canonical word, so "pompa", "pump" and "pompanya" match.
const CANON: Record<string, string> = {
  pompa: 'pump', pompanya: 'pump', toren: 'tank', tangki: 'tank', tandon: 'tank', bak: 'tank', sump: 'tank', penampung: 'tank',
  lampu: 'lamp', light: 'lamp', lights: 'lamp', kedip: 'blink', berkedip: 'blink', flashing: 'blink', flasher: 'blink', flip: 'blink', flop: 'blink',
  bintang: 'star', wye: 'star', segitiga: 'delta', maju: 'forward', kanan: 'forward', mundur: 'reverse', kiri: 'reverse', reversing: 'reverse', balik: 'reverse',
  berurutan: 'sequential', urut: 'sequential', urutan: 'sequence', sequence: 'sequence', bergantian: 'alternate', alternating: 'alternate', gantian: 'alternate',
  hitung: 'count', penghitung: 'count', counter: 'count', menghitung: 'count', jumlah: 'count', parkir: 'parking', parkiran: 'parking',
  suhu: 'temperature', temperatur: 'temperature', derajat: 'temperature', pemanas: 'heater', heating: 'heater', panaskan: 'heater', panas: 'heater', oven: 'heater',
  kipas: 'fan', blower: 'fan', exhaust: 'fan', pintu: 'door', garasi: 'garage', rolling: 'garage', elevator: 'lift', lantai: 'floor', floors: 'floor',
  botol: 'bottle', bottles: 'bottle', isi: 'fill', mengisi: 'fill', pengisian: 'fill', filling: 'fill', aduk: 'mix', mixer: 'mix', mixing: 'mix', pengaduk: 'mix',
  silinder: 'cylinder', pneumatik: 'pneumatic', gripper: 'grip', jepit: 'grip', penjepit: 'grip', tombol: 'button', pb: 'button', saklar: 'switch', selector: 'switch',
  tunda: 'delay', jeda: 'delay', delayed: 'delay', detik: 'second', seconds: 'second', menit: 'minute', pelampung: 'float', level: 'level', ketinggian: 'level',
  kompresor: 'compressor', tekanan: 'pressure', cuci: 'wash', washing: 'wash', bilas: 'rinse', peras: 'spin', sikat: 'brush', mobil: 'car', cars: 'car',
  penyeberangan: 'crossing', menyeberang: 'crossing', pejalan: 'pedestrian', zebra: 'crossing', pelican: 'crossing', kemas: 'pack', packaging: 'pack', kardus: 'box', boxes: 'box',
  cacat: 'reject', ng: 'reject', buang: 'reject', pendorong: 'pusher', dorong: 'pusher', darurat: 'estop', emergency: 'estop', estop: 'estop', keselamatan: 'safety',
  tangan: 'hand', press: 'press', lalu: 'traffic', lintas: 'traffic', simpang: 'intersection', perempatan: 'intersection', merah: 'red', kuning: 'yellow', hijau: 'green',
  analog: 'analog', '4-20ma': 'analog', persen: 'percent', setpoint: 'setpoint', histeresis: 'hysteresis', interlock: 'interlock', pengunci: 'latch', 'self-holding': 'latch',
  overload: 'overload', tor: 'overload', trip: 'overload', kontaktor: 'contactor', conveyor: 'conveyor', konveyor: 'conveyor', belt: 'conveyor', sensor: 'sensor',
  limit: 'limit', jog: 'jog', jogging: 'jog', inching: 'jog', alarm: 'alarm', buzzer: 'alarm', sirine: 'alarm', ack: 'acknowledge', acknowledge: 'acknowledge',
  tangga: 'stair', tukar: 'twoway', 'two-way': 'twoway', hotel: 'twoway', stairs: 'stair', staircase: 'stair', berjalan: 'running', running: 'running', chaser: 'running', sepi: 'clear', orang: 'person', people: 'person',
  dua: 'two', two: 'two', tiga: 'three', three: 'three', lokasi: 'station', tempat: 'station', remote: 'station', batch: 'batch', kuras: 'drain', drainase: 'drain', drain: 'drain',
};
const STOP = new Set(['dan', 'yang', 'dengan', 'untuk', 'pakai', 'saat', 'jika', 'lalu', 'atau', 'di', 'ke', 'dari', 'ada', 'buat', 'bikin', 'tolong', 'program', 'ladder', 'plc',
  'the', 'a', 'an', 'and', 'with', 'for', 'when', 'then', 'to', 'of', 'on', 'in', 'is', 'make', 'create', 'please', 'sebuah', 'satu', 'pada', 'akan', 'bisa', 'harus', 'agar', 'supaya']);

export function tokens(text: string): string[] {
  return text.toLowerCase()
    .replace(/[–—]/g, '-')
    .split(/[^a-z0-9\-]+/)
    .flatMap((w) => (w.includes('-') && !CANON[w] ? w.split('-') : [w]))
    .filter((w) => (w.length > 1 || /^\d$/.test(w)) && !STOP.has(w))
    // numbers stay as weak tokens ("#12") so "12 botol" prefers an example with 12 over one with 20
    .map((w) => (/^\d+$/.test(w) ? `#${w}` : CANON[w] ?? CANON[w.replace(/(nya|kan|an)$/, '')] ?? w));
}

interface Doc { entry: DatasetEntry; tf: Map<string, number>; len: number }

let index: { docs: Doc[]; df: Map<string, number>; avg: number } | null = null;
function build() {
  // combined two-machine programs are for training files; as prompt examples their other half is only noise
  const docs = EXAMPLES.filter((e) => !e.id.startsWith('syn-combo')).map((e) => {
    const words = tokens([...e.prompts.id, ...e.prompts.en, ...e.keywords, e.keywords.join(' ')].join(' '));
    const tf = new Map<string, number>();
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
    return { entry: e, tf, len: words.length };
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  index = { docs, df, avg: docs.reduce((a, d) => a + d.len, 0) / Math.max(1, docs.length) };
  return index;
}

/** Top-k distinct programs for a request (variants of one template count once). */
export function retrieve(request: string, k = 3): DatasetEntry[] {
  const { docs, df, avg } = index ?? build();
  const q = [...new Set(tokens(request))];
  const N = docs.length;
  const scored = docs.map((d) => {
    let s = 0;
    for (const w of q) {
      const f = d.tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.len / avg))));
    }
    return { e: d.entry, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const out: DatasetEntry[] = [];
  const seen = new Set<string>();
  for (const { e } of scored) {
    const family = e.id.replace(/-\d+$/, '');
    if (seen.has(family)) continue;
    seen.add(family);
    out.push(e);
    if (out.length === k) break;
  }
  return out;
}
