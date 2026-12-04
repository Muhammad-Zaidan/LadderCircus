import type { Lang } from '../../../i18n';
import type { LogicNode, Project } from '../../../core/types';
import { B, CMP, CTU, N, NC, NO, OR, OUT, P, RST, SET, TON, k, tag } from '../../../templates/dsl';
import { press, type Check } from '../types';
import type { Rng } from './rng';
import { ITEMS, LOADS, LOCATIONS, MACHINES, PERMISSIVES, an, cap, choose, dur, list, type Thing } from './text';

/* Synthetic program families. Each generator picks parameters, then returns
   - prompts in the words people use (several styles, Indonesian and English),
   - a build function that writes the ladder the way an experienced engineer would,
   - behaviour checks derived from the same parameters.
   Nothing is trusted blindly: every generated program must pass its checks and the AI JSON round trip
   (see synth.test.ts / dataset:verify) before it can be used as an example. */

export interface Synth {
  family: string;
  /** device stem, used as the tag-name suffix when two programs are combined */
  stem: string;
  /** identical keys mean identical programs and prompts: used to drop duplicates */
  key: string;
  keywords: string[];
  prompts: { id: string[]; en: string[] };
  build: (lang: Lang) => Project;
  checks: Check[];
}

export interface Ctx { multi?: boolean }

/** In a combined program every tag gets the part's suffix so names never clash. */
const namer = (sfx?: string) => (base: string) => (!sfx || base === sfx || base.endsWith('_' + sfx) ? base : `${base}_${sfx}`);
const opt = <T>(c: boolean, x: T): T[] => (c ? [x] : []);
const wait = (ms: number, expect?: Check['expect'], why?: string): Check => ({ wait: ms, ...(expect ? { expect } : {}), ...(why ? { why } : {}) });
const set = (d: Check['do'], ms = 50, expect?: Check['expect'], why?: string): Check => ({ do: d, wait: ms, ...(expect ? { expect } : {}), ...(why ? { why } : {}) });
const pulse = (name: string): Check[] => [{ do: { [name]: true }, wait: 50 }, { do: { [name]: false }, wait: 50 }];
/** Re-sample every expectation one scan later, so an output that flickers scan-to-scan cannot pass by luck. */
const stable = (ck: Check[]): Check[] => ck.flatMap((c) => (c.expect ? [c, { wait: 0, expect: c.expect }] : [c]));
/** Power-up check: nothing runs before anyone asks. */
const idle = (...names: string[]): Check => wait(20, Object.fromEntries(names.map((n) => [n, false])), 'nothing runs at power-up');
const pick2 = (r: Rng, id: string[], en: string[]) => ({ id: choose(r, id, r.chance(0.5) ? 3 : 2), en: choose(r, en, r.chance(0.5) ? 2 : 1) });

// ───────────────────────────── 1. motor start/stop station ─────────────────────────────
export function motor(r: Rng, c: Ctx): Synth {
  const m = r.pick(MACHINES);
  const g = namer(c.multi ? m.stem : undefined);
  const stations = r.weighted([[1, 6], [2, 3], [3, 1]] as const);
  const ol = r.chance(0.85), es = r.chance(0.3), runLamp = r.chance(0.5), tripLamp = ol && r.chance(0.35);
  const warn = r.chance(0.25) ? r.pick([2000, 3000, 5000]) : 0;
  const auto = r.chance(0.2) ? r.pick([5000, 10000, 15000, 20000, 30000, 60000]) : 0;
  const perms = r.chance(0.3) ? r.sample(PERMISSIVES, r.int(1, 2)) : [];
  const locs = r.sample(LOCATIONS, stations);
  const START = locs.map((_, i) => g(stations === 1 ? 'START' : `START${i + 1}`));
  const STOP = locs.map((_, i) => g(stations === 1 ? 'STOP' : `STOP${i + 1}`));
  const KM = g(`KM_${m.stem}`), OL = g('OL'), ES = g('ESTOP'), HORN = g('HORN'), H_RUN = g('H_RUN'), H_TRIP = g('H_TRIP');

  const feats = (lang: Lang) => {
    const L = (id: string, en: string) => (lang === 'id' ? id : en);
    return [
      ...opt(stations > 1, L(`bisa start/stop dari ${stations} tempat (${list(locs.map((l) => l.id), 'id')})`, `start/stop from ${stations} places (${list(locs.map((l) => l.en), 'en')})`)),
      ...opt(ol, L(r.pick(['ada proteksi overload (TOR)', 'pakai pengaman overload', 'kalau TOR trip motor mati']), r.pick(['overload protection', 'the overload relay stops it'])))
      , ...opt(es, L('ada emergency stop', 'an emergency stop')),
      ...opt(perms.length > 0, L(`hanya bisa jalan jika ${list(perms.map((p) => p.id), 'id')}`, `it may only run when ${list(perms.map((p) => p.en), 'en')}`)),
      ...opt(warn > 0, L(`horn bunyi ${dur(warn, 'id', r)} sebelum motor jalan`, `a horn sounds for ${dur(warn, 'en', r)} before it starts`)),
      ...opt(auto > 0, L(`mati otomatis setelah jalan ${dur(auto, 'id', r)}`, `it stops by itself after running ${dur(auto, 'en', r)}`)),
      ...opt(runLamp, L(r.pick(['lampu indikator saat jalan', 'pilot lamp RUN']), 'a run lamp')),
      ...opt(tripLamp, L('lampu trip saat overload', 'a trip lamp on overload')),
    ];
  };
  const F = (lang: Lang, sep = ', ') => { const f = feats(lang); return !f.length ? '' : lang === 'en' ? `${sep === ', ' ? '; ' : sep}${f.join('; ')}` : sep + list(f, lang); };
  const prompts = pick2(r, [
    `Buat program ladder start stop ${m.id} dengan self holding${F('id')}.`,
    `tolong bikinin ladder ${m.id} pakai tombol start sama stop${F('id')}`,
    `Rangkaian pengunci untuk ${m.id}${F('id', ': ')}`,
    `${cap(m.id)} dijalankan dengan push button START dan dimatikan dengan STOP${F('id', '; ')}.`,
    `program PLC kontrol ${m.id} (start/stop${F('id')})`,
  ], [
    `Start/stop control for ${an(m.en)} with a latching circuit${F('en')}.`,
    `Ladder program for ${an(m.en)}: START and STOP push buttons${F('en')}.`,
    `I need ${an(m.en)} starter with self-holding${F('en')}.`,
  ]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const st = locs.map((l, i) => b.input(START[i], b.L(`Tombol start ${m.id}${stations > 1 ? ` (${l.id})` : ''}`, `${cap(m.en)} start${stations > 1 ? ` (${l.en})` : ''}`)));
    const sp = locs.map((l, i) => b.input(STOP[i], b.L(`Tombol stop ${m.id}${stations > 1 ? ` (${l.id})` : ''}`, `${cap(m.en)} stop${stations > 1 ? ` (${l.en})` : ''}`)));
    const olT = ol ? b.input(OL, b.L('Overload TOR, ON saat trip', 'Overload relay, ON when tripped'), 'switch') : '';
    const esT = es ? b.input(ES, b.L('Emergency stop, ON saat ditekan', 'Emergency stop, ON when pressed'), 'switch') : '';
    const pT = perms.map((p) => b.input(g(p.name), b.L(`ON jika ${p.id}`, `ON when ${p.en}`), 'sensor'));
    const km = b.output(KM, b.L(`Kontaktor ${m.id}`, `${cap(m.en)} contactor`));
    const req = warn ? b.mem(g('M_REQ'), b.L('Permintaan jalan', 'Run request')) : km;
    const tw = warn ? b.timer(g('T_WARN'), b.L('Waktu peringatan', 'Warning time')) : '';
    const horn = warn ? b.output(HORN, b.L('Horn peringatan start', 'Start warning horn')) : '';
    const tr = auto ? b.timer(g('T_RUN'), b.L('Batas waktu jalan', 'Run time limit')) : '';
    const blocks = [...opt(!!olT, b.L('overload', 'overload')), ...opt(!!esT, 'E-stop'), ...opt(!!tr, b.L('batas waktu', 'the time limit'))];
    b.r([OR(...st.map((t) => NO(t)), NO(req)), ...sp.map((t) => NC(t)), ...opt(!!olT, NC(olT)), ...opt(!!esT, NC(esT)), ...pT.map((t) => NO(t)), ...opt(!!tr, NC(tr))], [OUT(req)],
      b.L('Pengunci', 'Latch'),
      b.L(`START mengunci ${warn ? 'permintaan jalan' : 'kontaktor'} lewat kontak bantunya; STOP${blocks.length ? `, ${list(blocks, 'id')}` : ''} memutus pengunci.${perms.length ? ' Syarat jalan dipasang seri.' : ''}`,
        `START latches the ${warn ? 'run request' : 'contactor'} through its own contact; STOP${blocks.length ? `, ${list(blocks, 'en')}` : ''} break the latch.${perms.length ? ' Permissives are in series.' : ''}`));
    if (warn) {
      b.r([NO(req)], [TON(tw, warn)], b.L('Waktu peringatan', 'Warning time'), b.L(`Setelah START, timer menghitung ${dur(warn, 'id')}.`, `After START the timer counts ${dur(warn, 'en')}.`));
      b.r([NO(req), NC(tw)], [OUT(horn)], 'Horn', b.L('Horn bunyi selama waktu peringatan.', 'The horn sounds during the warning time.'));
      b.r([NO(req), NO(tw)], [OUT(km)], b.L('Motor', 'Motor'), b.L('Motor jalan setelah peringatan selesai.', 'The motor starts when the warning is over.'));
    }
    if (auto) b.r([NO(km)], [TON(tr, auto)], b.L('Batas waktu', 'Time limit'), b.L(`Setelah jalan ${dur(auto, 'id')}, timer memutus pengunci.`, `After running ${dur(auto, 'en')} the timer breaks the latch.`));
    if (runLamp) b.r([NO(km)], [OUT(b.output(H_RUN, b.L('Lampu jalan', 'Run lamp')))], b.L('Lampu jalan', 'Run lamp'), b.L('Menyala selama motor jalan.', 'On while the motor runs.'));
    if (tripLamp) b.r([NO(olT)], [OUT(b.output(H_TRIP, b.L('Lampu trip', 'Trip lamp')))], b.L('Lampu trip', 'Trip lamp'), b.L('Menyala saat overload trip.', 'On while the overload is tripped.'));
    return b.project(b.L(`Start-stop ${m.id}`, `${cap(m.en)} start/stop`), '', 'synth-motor');
  };

  const ck: Check[] = [];
  if (perms.length) ck.push(set(Object.fromEntries(perms.map((p) => [g(p.name), true])), 20));
  ck.push(idle(KM, ...(warn ? [HORN] : []), ...(runLamp ? [H_RUN] : [])));
  const startSeq = (i: number): Check[] => [...press(START[i]), ...(warn
    ? [wait(0, { [HORN]: true, [KM]: false }, 'horn warns first'), wait(warn, { [KM]: true, [HORN]: false }, 'starts after the warning')]
    : [wait(50, { [KM]: true }, 'START latches')])];
  ck.push(...startSeq(0));
  if (runLamp) ck.push(wait(10, { [H_RUN]: true }));
  ck.push(...press(STOP[0]), wait(20, { [KM]: false }, 'STOP'));
  for (let i = 1; i < stations; i++) ck.push(...startSeq(i), ...press(STOP[i]), wait(20, { [KM]: false }, `station ${i + 1}`));
  if (ol) ck.push(...startSeq(0), set({ [OL]: true }, 50, { [KM]: false, ...(tripLamp ? { [H_TRIP]: true } : {}) }, 'overload trips'), set({ [OL]: false }, 50, { [KM]: false }, 'no restart by itself'));
  if (es) ck.push(...startSeq(0), set({ [ES]: true }, 50, { [KM]: false }, 'E-stop'), ...press(START[0]), wait(warn + 100, { [KM]: false }, 'blocked while E-stop held'), set({ [ES]: false }));
  if (perms.length) { const p = g(perms[0].name); ck.push(...startSeq(0), set({ [p]: false }, 50, { [KM]: false }, 'permissive lost'), ...press(START[0]), wait(warn + 100, { [KM]: false }, 'no start without permissive'), set({ [p]: true }, 20)); }
  if (auto) ck.push(...press(START[0]), wait(warn + auto - 450, { [KM]: true }), wait(600, { [KM]: false }, 'stops by itself'));

  return {
    family: 'motor', stem: m.stem, key: JSON.stringify(['motor', m.stem, stations, ol, es, runLamp, tripLamp, warn, auto, perms.map((p) => p.name), prompts]),
    keywords: ['motor', 'start', 'stop', 'pengunci', 'latch', 'self holding', ...m.kw, ...opt(ol, 'overload'), ...opt(es, 'estop'), ...opt(warn > 0, 'horn'), ...opt(auto > 0, 'timer'), ...opt(stations > 1, 'station')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 2. sequential start ─────────────────────────────
export function sequence(r: Rng, c: Ctx): Synth {
  const n = r.weighted([[2, 3], [3, 4], [4, 2], [5, 1]] as const);
  const generic = r.chance(0.4);
  const line: Thing[] = generic
    ? Array.from({ length: n }, (_, i) => ({ id: `motor ${i + 1}`, en: `motor ${i + 1}`, stem: `M${i + 1}`, kw: ['motor'] }))
    : r.chance(0.5)
      ? Array.from({ length: n }, (_, i) => ({ id: `konveyor ${i + 1}`, en: `conveyor ${i + 1}`, stem: `CV${i + 1}`, kw: ['konveyor', 'conveyor'] }))
      : r.sample(MACHINES, n);
  const stem = 'SEQ';
  const g = namer(c.multi ? stem : undefined);
  const same = r.chance(0.6);
  const d0 = r.pick([2000, 3000, 5000, 10000]);
  const delays = Array.from({ length: n - 1 }, () => (same ? d0 : r.pick([2000, 3000, 4000, 5000, 8000, 10000])));
  const reverse = r.chance(0.35);
  const sd = reverse ? r.pick([2000, 3000, 5000]) : 0;
  const ol = r.chance(0.6), es = r.chance(0.25);
  const KM = line.map((m) => g(`KM_${m.stem}`));
  const START = g('START'), STOP = g('STOP'), OL = g('OL'), ES = g('ESTOP');

  const names = (lang: Lang) => list(line.map((m) => m[lang]), lang);
  const delayText = (lang: Lang) => same
    ? (lang === 'id' ? `jeda ${dur(d0, 'id', r)} tiap motor` : `${dur(d0, 'en', r)} apart`)
    : (lang === 'id' ? `jeda ${list(delays.map((d) => dur(d, 'id')), 'id')}` : `delays of ${list(delays.map((d) => dur(d, 'en')), 'en')}`);
  const stopText = (lang: Lang) => reverse
    ? (lang === 'id' ? `saat STOP berhenti berurutan terbalik (yang terakhir duluan) jeda ${dur(sd, 'id', r)}` : `on STOP they stop in reverse order, last one first, ${dur(sd, 'en', r)} apart`)
    : (lang === 'id' ? r.pick(['STOP mematikan semua', 'tombol STOP mematikan semuanya sekaligus']) : 'STOP stops them all at once');
  const extra = (lang: Lang) => list([stopText(lang), ...opt(ol, lang === 'id' ? 'overload mematikan semua seketika' : 'an overload stops everything at once'), ...opt(es, lang === 'id' ? 'emergency stop mematikan semua' : 'an emergency stop stops all')], lang);
  const prompts = pick2(r, [
    `Buat program start berurutan untuk ${names('id')}, ${delayText('id')}; ${extra('id')}.`,
    `sequential start ${n} motor (${names('id')}) pakai timer, ${delayText('id')}, ${extra('id')}`,
    `${cap(names('id'))} menyala satu per satu setelah START dengan ${delayText('id')}. ${cap(extra('id'))}.`,
    `tolong buat ladder motor jalan bergiliran: ${names('id')}, ${delayText('id')}, ${extra('id')}`,
  ], [
    `Sequential start of ${names('en')}, ${delayText('en')}; ${extra('en')}.`,
    `After START, ${names('en')} start one after another (${delayText('en')}). ${cap(extra('en'))}.`,
  ]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const st = b.input(START, b.L('Tombol start urutan', 'Sequence start'));
    const sp = b.input(STOP, b.L('Tombol stop', 'Stop button'));
    const olT = ol ? b.input(OL, b.L('Overload (gabungan), ON saat trip', 'Overload (common), ON when tripped'), 'switch') : '';
    const esT = es ? b.input(ES, b.L('Emergency stop, ON saat ditekan', 'Emergency stop, ON when pressed'), 'switch') : '';
    const run = b.mem(g('M_RUN'), b.L('Urutan aktif', 'Sequence running'));
    const km = line.map((m, i) => b.output(KM[i], b.L(`Kontaktor ${m.id}`, `${cap(m.en)} contactor`)));
    const tOn = delays.map((_, i) => b.timer(g(`T_ON${i + 1}`), b.L(`Jeda start ${line[i + 1].id}`, `Start delay ${line[i + 1].en}`)));
    const tOff = reverse ? delays.map((_, i) => b.timer(g(`T_OFF${i + 1}`), b.L(`Jeda stop ${line[i].id}`, `Stop delay ${line[i].en}`))) : [];
    const trips = [...opt(!!olT, NC(olT)), ...opt(!!esT, NC(esT))];
    b.r([OR(NO(st), NO(run)), NC(sp), ...trips], [OUT(run)], b.L('Urutan', 'Sequence'), b.L('START mengunci bit urutan; STOP memutusnya.', 'START latches the sequence bit; STOP breaks it.'));
    delays.forEach((d, i) => b.r([...opt(reverse, NO(run)), NO(km[i])], [TON(tOn[i], d)], b.L(`Jeda ${i + 1}`, `Delay ${i + 1}`),
      b.L(`${dur(d, 'id')} setelah ${line[i].id} jalan, ${line[i + 1].id} boleh start.`, `${dur(d, 'en')} after ${line[i].en} runs, ${line[i + 1].en} may start.`)));
    line.forEach((m, i) => {
      const startCond: LogicNode[] = i === 0 ? [NO(run)] : [NO(run), NO(tOn[i - 1])];
      if (reverse && i < n - 1) {
        b.r([OR(startCond.length === 1 ? startCond[0] : startCond, [NO(km[i]), NC(run), NC(tOff[i])]), ...trips], [OUT(km[i])], cap(m[lang]),
          b.L(`Start berurutan; setelah STOP tetap jalan sampai motor sesudahnya mati dan jeda stop selesai.`, `Starts in sequence; after STOP it keeps running until the next motor has stopped and its stop delay is done.`));
      } else {
        b.r([...startCond, ...(reverse ? trips : [])], [OUT(km[i])], cap(m[lang]), i === 0
          ? b.L('Motor pertama jalan bersama bit urutan.', 'The first motor runs with the sequence bit.')
          : b.L(`Jalan setelah jeda ${i}.`, `Runs after delay ${i}.`));
      }
    });
    if (reverse) delays.forEach((_, i) => b.r([NC(run), NO(km[i]), NC(km[i + 1])], [TON(tOff[i], sd)], b.L(`Jeda stop ${i + 1}`, `Stop delay ${i + 1}`),
      b.L(`Setelah ${line[i + 1].id} mati, ${line[i].id} mati ${dur(sd, 'id')} kemudian.`, `Once ${line[i + 1].en} is off, ${line[i].en} stops ${dur(sd, 'en')} later.`)));
    return b.project(b.L('Start berurutan', 'Sequential start'), '', 'synth-sequence');
  };

  const all = (v: boolean) => Object.fromEntries(KM.map((x) => [x, v]));
  const ck: Check[] = [idle(...KM), ...press(START), wait(0, { [KM[0]]: true, [KM[1]]: false })];
  let t = 150, at = 0;
  delays.forEach((d, i) => { at += d; ck.push(wait(at - 300 - t, { [KM[i + 1]]: false }), wait(600, { [KM[i + 1]]: true }, `motor ${i + 2} after its delay`)); t = at + 300; });
  const total = at;
  if (!reverse) ck.push(...press(STOP), wait(0, all(false), 'STOP stops all'));
  else {
    ck.push(...press(STOP), wait(0, { [KM[n - 1]]: false, [KM[n - 2]]: true }, 'last motor stops first'));
    let u = 150;
    for (let j = 1; j < n; j++) { const off = j * sd; ck.push(wait(off - 300 - u, { [KM[n - 1 - j]]: true }), wait(600, { [KM[n - 1 - j]]: false }, 'reverse stop order')); u = off + 300; }
  }
  if (ol) ck.push(...press(START), wait(total + 300, all(true)), set({ [OL]: true }, 50, all(false), 'overload stops all at once'), set({ [OL]: false }, 50, all(false)));
  if (es) ck.push(...press(START), wait(total + 300, all(true)), set({ [ES]: true }, 50, all(false), 'E-stop stops all'), set({ [ES]: false }, 50, all(false)));

  return {
    family: 'sequence', stem, key: JSON.stringify(['seq', line.map((m) => m.stem), delays, sd, ol, es, prompts]),
    keywords: ['sequential', 'berurutan', 'urutan', 'motor', 'timer', 'start', 'delay', 'jeda', ...line.flatMap((m) => m.kw), ...opt(reverse, 'reverse'), ...opt(ol, 'overload')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 3. timer functions ─────────────────────────────
type TimerMode = 'ondelay' | 'offdelay' | 'pulse' | 'stair' | 'flasher' | 'delayon-autooff';
export function timerFn(r: Rng, c: Ctx): Synth {
  const mode = r.pick<TimerMode>(['ondelay', 'offdelay', 'pulse', 'stair', 'flasher', 'delayon-autooff']);
  const load = r.pick(LOADS);
  const g = namer(c.multi ? load.stem : undefined);
  const Y = g(load.stem === 'LAMP' || load.stem === 'PILOT' ? `H_${load.stem}` : load.stem === 'PUMP' || load.stem === 'CONV' || load.stem === 'FAN' ? `KM_${load.stem}` : load.stem);
  const inKind = mode === 'pulse' || mode === 'stair' || mode === 'delayon-autooff' ? 'pb' : mode === 'flasher' ? 'sw' : r.pick(['sw', 'sensor'] as const);
  const IN = g(inKind === 'pb' ? 'PB' : inKind === 'sw' ? 'SW' : 'SENSOR');
  const inText = { pb: { id: 'tombol', en: 'push button' }, sw: { id: 'saklar', en: 'switch' }, sensor: { id: 'sensor', en: 'sensor' } }[inKind];
  const T = (mode === 'offdelay' || mode === 'ondelay') && r.chance(0.15) ? r.pick([60000, 120000]) : r.pick([1000, 2000, 3000, 5000, 8000, 10000, 15000, 20000, 30000]);
  const T2 = r.pick([2000, 3000, 5000, 10000]);
  const on = r.pick([300, 500, 1000, 2000]), off = r.pick([300, 500, 1000, 2000]);
  const L = load;
  const d = (ms: number, lang: Lang) => dur(ms, lang, r);

  const P_: Record<TimerMode, [string[], string[]]> = {
    ondelay: [[
      `${cap(L.id)} menyala ${d(T, 'id')} setelah ${inText.id} ON, langsung mati saat ${inText.id} OFF.`,
      `timer on delay ${d(T, 'id')}: ${inText.id} aktif → ${L.id} nyala setelah ${d(T, 'id')}`,
      `buat tunda nyala ${L.id} ${d(T, 'id')} pakai ${inText.id}, kalau ${inText.id} lepas sebelum waktunya ${L.id} tidak nyala`,
    ], [`${cap(L.en)} turns on ${d(T, 'en')} after the ${inText.en} is on and off at once when it goes off.`, `On-delay timer of ${d(T, 'en')} from ${an(inText.en)} to ${an(L.en)}.`]],
    offdelay: [[
      `${cap(L.id)} nyala selama ${inText.id} ON dan tetap nyala ${d(T, 'id')} setelah ${inText.id} OFF.`,
      `off delay ${d(T, 'id')} untuk ${L.id} pakai ${inText.id}`,
      `${L.id} jangan langsung mati, tunda ${d(T, 'id')} setelah ${inText.id} dimatikan`,
    ], [`${cap(L.en)} follows the ${inText.en} and stays on for ${d(T, 'en')} after it goes off.`, `Off-delay of ${d(T, 'en')} for ${an(L.en)}.`]],
    pulse: [[
      `Sekali tekan tombol, ${L.id} nyala tepat ${d(T, 'id')} lalu mati sendiri (tombol ditahan tidak memperpanjang).`,
      `buat pulse timer ${d(T, 'id')} untuk ${L.id} dari push button`,
      `one shot ${L.id} ${d(T, 'id')} tiap tombol ditekan`,
    ], [`Each press of the button turns the ${L.en} on for exactly ${d(T, 'en')}; holding the button does not extend it.`, `Pulse timer: ${L.en} on for ${d(T, 'en')} per button press.`]],
    stair: [[
      `${cap(L.id)} nyala ${d(T, 'id')} setiap tombol ditekan, tekan lagi saat masih nyala = waktunya diulang dari awal.`,
      `seperti lampu tangga: tombol → ${L.id} nyala ${d(T, 'id')}, bisa diperpanjang dengan menekan lagi`,
      `timer retrigger ${d(T, 'id')} untuk ${L.id}`,
    ], [`Staircase timer: each press turns the ${L.en} on for ${d(T, 'en')}, pressing again restarts the time.`, `Retriggerable ${d(T, 'en')} timer for ${an(L.en)}.`]],
    flasher: [[
      `${cap(L.id)} berkedip nyala ${d(on, 'id')} mati ${d(off, 'id')} selama saklar ON.`,
      `flip flop ${L.id}: ON ${d(on, 'id')}, OFF ${d(off, 'id')}, aktif kalau saklar dinyalakan`,
      `buat ${L.id} kedip-kedip pakai 2 timer (${d(on, 'id')} nyala, ${d(off, 'id')} mati)`,
    ], [`Flash the ${L.en}: ${d(on, 'en')} on, ${d(off, 'en')} off while the switch is on.`, `Blinking ${L.en} with ${d(on, 'en')} on / ${d(off, 'en')} off.`]],
    'delayon-autooff': [[
      `Tekan tombol, ${d(T, 'id')} kemudian ${L.id} nyala selama ${d(T2, 'id')} lalu mati sendiri.`,
      `tunda ${d(T, 'id')} lalu ${L.id} ON ${d(T2, 'id')} setelah tombol ditekan`,
    ], [`Press the button: after ${d(T, 'en')} the ${L.en} turns on for ${d(T2, 'en')}, then off by itself.`]],
  };
  const prompts = pick2(r, P_[mode][0], P_[mode][1]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const inp = b.input(IN, b.L(cap(inText.id), cap(inText.en)), inKind === 'pb' ? 'pushbutton' : inKind === 'sw' ? 'switch' : 'sensor');
    const y = b.output(Y, b.L(cap(L.id), cap(L.en)));
    const t1 = b.timer(g(mode === 'flasher' ? 'T_ON' : 'T1'), b.L(mode === 'flasher' ? 'Fase nyala' : 'Timer', mode === 'flasher' ? 'On phase' : 'Timer'));
    switch (mode) {
      case 'ondelay':
        b.r([NO(inp)], [TON(t1, T)], b.L('Tunda nyala', 'On delay'), b.L(`Timer menghitung ${dur(T, 'id')} selama input ON; OFF mereset.`, `The timer counts ${dur(T, 'en')} while the input is on; off resets it.`));
        b.r([NO(t1)], [OUT(y)], cap(L[lang]), b.L('Menyala saat timer selesai.', 'On when the timer is done.'));
        break;
      case 'offdelay':
        b.r([OR(NO(inp), [NO(y), NC(t1)])], [OUT(y)], cap(L[lang]), b.L('Menyala dengan input, lalu mengunci diri sampai tunda mati selesai.', 'On with the input, then holds itself until the off-delay is done.'));
        b.r([NC(inp), NO(y)], [TON(t1, T)], b.L('Tunda mati', 'Off delay'), b.L(`Setelah input OFF, hitung ${dur(T, 'id')}.`, `After the input goes off, count ${dur(T, 'en')}.`));
        break;
      case 'pulse':
        b.r([OR(P(inp), NO(y)), NC(t1)], [OUT(y)], cap(L[lang]), b.L('Tepi naik tombol menyalakan dan mengunci; timer memutus. Tombol ditahan tidak memicu ulang.', 'The button rising edge sets and holds it; the timer ends it. Holding the button does not retrigger.'));
        b.r([NO(y)], [TON(t1, T)], b.L('Lama pulsa', 'Pulse time'), b.L(`Menghitung ${dur(T, 'id')} selama output ON.`, `Counts ${dur(T, 'en')} while the output is on.`));
        break;
      case 'stair':
        b.r([OR(NO(inp), NO(y)), NC(t1)], [OUT(y)], cap(L[lang]), b.L('Tombol menyalakan dan mengunci; timer mematikan.', 'The button sets and holds it; the timer ends it.'));
        b.r([NO(y), NC(inp)], [TON(t1, T)], b.L('Waktu nyala', 'On time'), b.L('Menekan tombol lagi mereset timer, jadi waktu dihitung ulang.', 'Pressing again resets the timer, so the time restarts.'));
        break;
      case 'flasher': {
        const t2 = b.timer(g('T_OFF'), b.L('Fase mati', 'Off phase'));
        b.r([NO(inp), NC(t2)], [TON(t1, on)], b.L('Fase nyala', 'On phase'), b.L('Berjalan selama saklar ON; direset oleh fase mati sehingga berulang.', 'Runs while the switch is on; the off phase resets it so it repeats.'));
        b.r([NO(t1)], [TON(t2, off)], b.L('Fase mati', 'Off phase'), b.L('Mulai setelah fase nyala selesai.', 'Starts when the on phase is done.'));
        b.r([NO(inp), NC(t1)], [OUT(y)], cap(L[lang]), b.L('Nyala selama fase nyala.', 'On during the on phase.'));
        break;
      }
      case 'delayon-autooff': {
        const m = b.mem(g('M_CYCLE'), b.L('Siklus aktif', 'Cycle active'));
        const t2 = b.timer(g('T2'), b.L('Lama nyala', 'On time'));
        b.r([OR(P(inp), NO(m)), NC(t2)], [OUT(m)], b.L('Siklus', 'Cycle'), b.L('Tombol memulai siklus; selesai saat timer kedua habis.', 'The button starts the cycle; it ends when the second timer is done.'));
        b.r([NO(m)], [TON(t1, T)], b.L('Tunda', 'Delay'), b.L(`Tunggu ${dur(T, 'id')}.`, `Wait ${dur(T, 'en')}.`));
        b.r([NO(t1)], [TON(t2, T2)], b.L('Lama nyala', 'On time'), b.L(`Lalu nyala ${dur(T2, 'id')}.`, `Then on for ${dur(T2, 'en')}.`));
        b.r([NO(t1), NC(t2)], [OUT(y)], cap(L[lang]), b.L('Nyala di antara kedua timer.', 'On between the two timers.'));
        break;
      }
    }
    return b.project(b.L(`${cap(L.id)} dengan timer`, `${cap(L.en)} timer`), '', 'synth-timer');
  };

  const ck: Check[] = [idle(Y)];
  switch (mode) {
    case 'ondelay': ck.push(set({ [IN]: true }, T - 300, { [Y]: false }), wait(600, { [Y]: true }, 'on after the delay'), set({ [IN]: false }, 50, { [Y]: false }),
      set({ [IN]: true }, T / 2), set({ [IN]: false }, T, { [Y]: false }, 'a short input does not switch on')); break;
    case 'offdelay': ck.push(set({ [IN]: true }, 100, { [Y]: true }), set({ [IN]: false }, T - 300, { [Y]: true }, 'still on during the off-delay'), wait(600, { [Y]: false })); break;
    case 'pulse': ck.push(...press(IN), wait(0, { [Y]: true }), wait(T - 450, { [Y]: true }), wait(600, { [Y]: false }, 'off after the pulse'),
      set({ [IN]: true }, T + 400, { [Y]: false }, 'holding the button does not extend'), set({ [IN]: false }, 50)); break;
    case 'stair': ck.push(...press(IN), wait(T / 2, { [Y]: true }), ...press(IN), wait(T - 350, { [Y]: true }, 'second press restarts the time'), wait(600, { [Y]: false })); break;
    case 'flasher': ck.push(set({ [IN]: true }, on / 2, { [Y]: true }), wait(on / 2 + off / 2, { [Y]: false }), wait(off / 2 + on / 2, { [Y]: true }, 'blinks'), set({ [IN]: false }, 50, { [Y]: false })); break;
    case 'delayon-autooff': ck.push(...press(IN), wait(T - 450, { [Y]: false }), wait(600, { [Y]: true }), wait(T2 - 600, { [Y]: true }), wait(600, { [Y]: false }, 'off by itself'),
      set({ [IN]: true }, 2 * T + T2 + 300, { [Y]: false }, 'a held button does not start a new cycle'), set({ [IN]: false }, 50)); break;
  }

  return {
    family: 'timer', stem: load.stem, key: JSON.stringify(['timer', mode, load.stem, inKind, T, T2, on, off, prompts]),
    keywords: ['timer', ...load.kw, ...{ ondelay: ['delay', 'tunda', 'on delay', 'ton'], offdelay: ['off delay', 'tunda mati'], pulse: ['pulse', 'one shot', 'pulsa'], stair: ['stair', 'tangga', 'retrigger'], flasher: ['blink', 'kedip', 'flasher'], 'delayon-autooff': ['delay', 'tunda', 'auto off'] }[mode]],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 4. counter ─────────────────────────────
export function counter(r: Rng, c: Ctx): Synth {
  const item = r.pick(ITEMS);
  const variant = r.pick(['lamp', 'conveyor', 'auto'] as const);
  const n = r.pick([3, 4, 5, 6, 8, 10, 12, 20, 24]);
  const pause = r.pick([2000, 3000, 5000]);
  const g = namer(c.multi ? 'CNT' : undefined);
  const SEN = g('SENSOR'), RES = g('RESET'), START = g('START'), STOP = g('STOP'), KM = g('KM_CONV'), H = g('H_FULL'), C = g('C_COUNT');
  const it = item;

  const prompts = variant === 'lamp' ? pick2(r, [
    `Hitung ${it.id} yang lewat sensor, kalau sudah ${n} lampu menyala; tombol RESET untuk mengulang hitungan.`,
    `counter ${n} ${it.id}, output lampu saat penuh, ada reset`,
    `program penghitung ${it.id}: tiap sensor mendeteksi tambah 1, ${n} buah → lampu ON`,
  ], [`Count ${it.en} at a sensor; at ${n} a lamp turns on. A RESET button clears the count.`, `Counter of ${n} ${it.en} with a full lamp and reset.`])
    : variant === 'conveyor' ? pick2(r, [
      `Konveyor START/STOP, sensor menghitung ${it.id}; setelah ${n} buah konveyor berhenti dan lampu penuh menyala. RESET mengulang hitungan dan konveyor jalan lagi.`,
      `conveyor berhenti otomatis tiap ${n} ${it.id}, pakai counter, tombol reset untuk lanjut`,
      `isi ${n} ${it.id} per dus: konveyor jalan sampai hitungan ${n} lalu stop, reset untuk dus berikutnya`,
    ], [`Conveyor with START/STOP; a sensor counts ${it.en}, at ${n} the conveyor stops and a full lamp turns on. RESET clears the count and the conveyor runs again.`])
      : pick2(r, [
        `Konveyor START/STOP menghitung ${it.id}; tiap ${n} buah konveyor berhenti ${dur(pause, 'id', r)} (ganti dus), lalu hitungan reset otomatis dan konveyor jalan lagi. Ada tombol RESET manual.`,
        `batch ${n} ${it.id}: stop ${dur(pause, 'id', r)} lalu lanjut otomatis, counter reset sendiri`,
      ], [`Conveyor counts ${it.en}; every ${n} it pauses ${dur(pause, 'en', r)} for a box change, then the count resets by itself and it runs again. Manual RESET too.`]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const sen = b.input(SEN, b.L(`Sensor ${it.id}`, `${cap(it.en)} sensor`), 'sensor');
    const res = b.input(RES, b.L('Reset hitungan', 'Reset count'));
    const cnt = b.counter(C, b.L(`Hitungan ${it.id}`, `${cap(it.en)} count`));
    const h = b.output(H, b.L('Lampu hitungan penuh', 'Count full lamp'));
    if (variant === 'lamp') {
      b.r([NO(sen)], [CTU(cnt, n, res)], b.L('Hitung', 'Count'), b.L(`Setiap ${it.id} menambah 1; RESET mengosongkan.`, `Each item adds 1; RESET clears it.`));
      b.r([NO(cnt)], [OUT(h)], b.L('Penuh', 'Full'), b.L(`Menyala saat hitungan mencapai ${n}.`, `On when the count reaches ${n}.`));
    } else {
      const st = b.input(START, b.L('Start konveyor', 'Conveyor start'));
      const sp = b.input(STOP, b.L('Stop konveyor', 'Conveyor stop'));
      const run = b.mem(g('M_RUN'), b.L('Konveyor diaktifkan', 'Conveyor enabled'));
      const km = b.output(KM, b.L('Motor konveyor', 'Conveyor motor'));
      b.r([OR(NO(st), NO(run)), NC(sp)], [OUT(run)], b.L('Start/stop', 'Start/stop'), b.L('Pengunci operasi konveyor.', 'Conveyor run latch.'));
      let rst = res;
      if (variant === 'auto') {
        const tp = b.timer(g('T_PAUSE'), b.L('Jeda ganti dus', 'Box change pause'));
        rst = b.mem(g('M_RST'), b.L('Reset hitungan', 'Count reset'));
        b.r([NO(cnt)], [TON(tp, pause)], b.L('Jeda', 'Pause'), b.L(`Saat penuh, tunggu ${dur(pause, 'id')}.`, `When full, wait ${dur(pause, 'en')}.`));
        b.r([OR(NO(res), NO(tp))], [OUT(rst)], 'Reset', b.L('Reset manual atau otomatis setelah jeda.', 'Manual reset or automatic after the pause.'));
      }
      b.r([NO(km), NO(sen)], [CTU(cnt, n, rst)], b.L('Hitung', 'Count'), b.L(`Menghitung ${it.id} selama konveyor jalan.`, 'Counts items while the conveyor runs.'));
      b.r([NO(run), NC(cnt)], [OUT(km)], b.L('Konveyor', 'Conveyor'), b.L(`Jalan selama aktif dan hitungan belum ${n}.`, `Runs while enabled and the count is below ${n}.`));
      b.r([NO(cnt)], [OUT(h)], b.L('Penuh', 'Full'), b.L(`Menyala saat hitungan ${n}.`, `On at ${n}.`));
    }
    return b.project(b.L(`Penghitung ${it.id}`, `${cap(it.en)} counter`), '', 'synth-counter');
  };

  const pulses = (k_: number) => Array.from({ length: k_ }, () => pulse(SEN)).flat();
  const ck: Check[] = variant === 'lamp'
    ? [idle(H), ...pulses(n - 1), wait(10, { [H]: false }), ...pulses(1), wait(10, { [H]: true }, `on at ${n}`), ...press(RES), wait(10, { [H]: false }, 'reset clears')]
    : [idle(KM, H), ...press(START), wait(10, { [KM]: true }), ...pulses(n - 1), wait(10, { [KM]: true, [H]: false }), ...pulses(1), wait(10, { [KM]: false, [H]: true }, `stops at ${n}`),
      ...(variant === 'conveyor' ? [...press(RES), wait(10, { [KM]: true, [H]: false }, 'reset restarts')] : [wait(pause - 400, { [KM]: false }), wait(600, { [KM]: true, [H]: false }, 'runs again after the pause')]),
      ...press(STOP), wait(10, { [KM]: false })];

  return {
    family: 'counter', stem: 'CNT', key: JSON.stringify(['cnt', variant, n, pause, prompts]),
    keywords: ['counter', 'hitung', 'count', 'sensor', ...it.kw, ...opt(variant !== 'lamp', 'conveyor'), ...opt(variant === 'auto', 'batch')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 5. analog on/off with hysteresis ─────────────────────────────
export function analog(r: Rng, c: Ctx): Synth {
  const kind = r.pick(['fill', 'drain', 'heat', 'cool', 'pressure'] as const);
  const max = r.pick([1000, 4000, 10000, 32000]);
  const unit = kind === 'fill' || kind === 'drain' ? { id: '%', en: '%', range: 100, pv: 'LEVEL', what: { id: 'level tangki', en: 'tank level' } }
    : kind === 'pressure' ? { id: ' bar', en: ' bar', range: r.pick([10, 16]), pv: 'PRESSURE', what: { id: 'tekanan', en: 'pressure' } }
      : { id: '°C', en: '°C', range: r.pick([100, 200, 400]), pv: 'TEMP', what: { id: 'suhu', en: 'temperature' } };
  const steps = kind === 'fill' || kind === 'drain' ? [10, 20, 25, 30, 40, 60, 70, 75, 80, 90] : Array.from({ length: 9 }, (_, i) => Math.round(unit.range * (i + 1) / 10));
  let [lo, hi] = r.sample(steps, 2).sort((a, b) => a - b);
  if (lo === hi) hi = lo + 1;
  const hh = r.chance(0.4) && hi < unit.range * 0.9 ? Math.min(unit.range, Math.round((hi + unit.range) / 2)) : 0;
  const auto = r.chance(0.4);
  const raw = (v: number) => Math.round((v / unit.range) * max);
  const below = kind === 'fill' || kind === 'heat' || kind === 'pressure';
  const act = { fill: { id: 'pompa pengisi', en: 'fill pump', name: 'KM_PUMP' }, drain: { id: 'pompa kuras', en: 'drain pump', name: 'KM_DRAIN' }, heat: { id: 'pemanas', en: 'heater', name: 'HEATER' }, cool: { id: 'kipas pendingin', en: 'cooling fan', name: 'KM_FAN' }, pressure: { id: 'kompresor', en: 'compressor', name: 'KM_COMP' } }[kind];
  const g = namer(c.multi ? unit.pv : undefined);
  const PV = g(unit.pv), Y = g(act.name), AUTO = g('AUTO'), AL = g('H_ALARM');
  const u = (v: number, lang: Lang) => `${v}${unit[lang]}`;
  const scale = (lang: Lang) => (lang === 'id' ? `sensor 0–${u(unit.range, 'id')} terbaca 0–${max}` : `the sensor reads 0–${max} for 0–${u(unit.range, 'en')}`);
  const extra = (lang: Lang) => list([...opt(auto, lang === 'id' ? 'hanya aktif jika saklar AUTO ON' : 'only when the AUTO switch is on'), ...opt(hh > 0, lang === 'id' ? `alarm jika ${unit.what.id} ≥ ${u(hh, 'id')}` : `an alarm at ${u(hh, 'en')} or more`)], lang);
  const ex = (lang: Lang) => (extra(lang) ? `, ${extra(lang)}` : '');
  const rule = (lang: Lang) => below
    ? (lang === 'id' ? `${act.id} ON saat ${unit.what.id} di bawah ${u(lo, 'id')} dan OFF saat mencapai ${u(hi, 'id')}` : `${act.en} on below ${u(lo, 'en')}, off at ${u(hi, 'en')}`)
    : (lang === 'id' ? `${act.id} ON saat ${unit.what.id} di atas ${u(hi, 'id')} dan OFF saat turun ke ${u(lo, 'id')}` : `${act.en} on above ${u(hi, 'en')}, off at ${u(lo, 'en')}`);
  const prompts = pick2(r, [
    `Kontrol ${unit.what.id} dengan sensor analog (${scale('id')}): ${rule('id')}${ex('id')}.`,
    `${cap(rule('id'))}, pakai histeresis. ${cap(scale('id'))}${ex('id')}.`,
    `program analog: ${rule('id')}; ${scale('id')}${ex('id')}`,
  ], [`Analog ${unit.what.en} control (${scale('en')}): ${rule('en')}${ex('en')}.`, `${cap(rule('en'))} with hysteresis; ${scale('en')}${ex('en')}.`]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const pv = b.analog(PV, b.L(`${cap(unit.what.id)}, 0–${max} = 0–${u(unit.range, 'id')}`, `${cap(unit.what.en)}, 0–${max} = 0–${u(unit.range, 'en')}`), max);
    const au = auto ? b.input(AUTO, b.L('Saklar AUTO', 'AUTO switch'), 'switch') : '';
    const y = b.output(Y, b.L(cap(act.id), cap(act.en)));
    const L_ = raw(lo), H_ = raw(hi);
    const logic: LogicNode[] = below
      ? [OR(CMP(tag(pv), '<', k(L_)), [NO(y), CMP(tag(pv), '<', k(H_))])]
      : [OR(CMP(tag(pv), '>', k(H_)), [NO(y), CMP(tag(pv), '>', k(L_))])];
    b.r([...logic, ...opt(!!au, NO(au))], [OUT(y)], cap(act[lang]),
      b.L(`${u(lo, 'id')} = ${L_}, ${u(hi, 'id')} = ${H_}. ${below ? `Nyala di bawah ${L_}, mengunci sampai ${H_}` : `Nyala di atas ${H_}, mengunci sampai turun ke ${L_}`} (histeresis).`,
        `${u(lo, 'en')} = ${L_}, ${u(hi, 'en')} = ${H_}. ${below ? `On below ${L_}, holds until ${H_}` : `On above ${H_}, holds until ${L_}`} (hysteresis).`));
    if (hh) b.r([CMP(tag(pv), '>=', k(raw(hh)))], [OUT(b.output(AL, b.L('Lampu alarm tinggi', 'High alarm lamp')))], b.L('Alarm', 'Alarm'), b.L(`${u(hh, 'id')} = ${raw(hh)}.`, `${u(hh, 'en')} = ${raw(hh)}.`));
    return b.project(b.L(`Kontrol ${unit.what.id}`, `${cap(unit.what.en)} control`), '', 'synth-analog');
  };

  const mid = Math.round((raw(lo) + raw(hi)) / 2), dl = Math.max(1, Math.round(raw(lo) * 0.5)), dh = Math.min(max, raw(hi) + Math.max(1, Math.round((max - raw(hi)) / 2)));
  const ck: Check[] = [...opt(auto || !below, idle(Y)), ...opt(auto, set({ [AUTO]: true }, 10))];
  if (below) ck.push(set({ [PV]: dl }, 30, { [Y]: true }, 'on when low'), set({ [PV]: mid }, 30, { [Y]: true }, 'holds in the band'), set({ [PV]: dh }, 30, { [Y]: false }, 'off at the high limit'), set({ [PV]: mid }, 30, { [Y]: false }, 'stays off in the band'), set({ [PV]: dl }, 30, { [Y]: true }));
  else ck.push(set({ [PV]: dh }, 30, { [Y]: true }, 'on when high'), set({ [PV]: mid }, 30, { [Y]: true }, 'holds in the band'), set({ [PV]: dl }, 30, { [Y]: false }, 'off at the low limit'), set({ [PV]: mid }, 30, { [Y]: false }, 'stays off in the band'), set({ [PV]: dh }, 30, { [Y]: true }));
  if (auto) ck.push(set({ [AUTO]: false }, 30, { [Y]: false }, 'AUTO off'));
  if (hh) ck.push(set({ [PV]: raw(hh) }, 20, { [AL]: true }, 'high alarm'), set({ [PV]: raw(hh) - 1 }, 20, { [AL]: false }));

  return {
    family: 'analog', stem: unit.pv, key: JSON.stringify(['an', kind, max, lo, hi, hh, auto, unit.range, prompts]),
    keywords: ['analog', 'histeresis', 'hysteresis', 'setpoint', 'compare', ...(kind === 'fill' || kind === 'drain' ? ['level', 'tank', 'tangki', 'pompa', 'pump'] : kind === 'pressure' ? ['tekanan', 'pressure', 'kompresor', 'compressor'] : ['suhu', 'temperature', kind === 'heat' ? 'heater' : 'fan']), ...opt(kind === 'drain', 'drain'), ...opt(hh > 0, 'alarm')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 6. alarm annunciator ─────────────────────────────
const ALARMS = [
  { id: 'suhu tinggi', en: 'high temperature', name: 'TEMP_HI' }, { id: 'tekanan tinggi', en: 'high pressure', name: 'PRESS_HI' },
  { id: 'level tinggi', en: 'high level', name: 'LEVEL_HI' }, { id: 'gas bocor', en: 'gas leak', name: 'GAS' }, { id: 'pintu terbuka', en: 'door open', name: 'DOOR_OPEN' },
  { id: 'asap terdeteksi', en: 'smoke detected', name: 'SMOKE' }, { id: 'level rendah', en: 'low level', name: 'LEVEL_LO' }, { id: 'getaran tinggi', en: 'high vibration', name: 'VIB_HI' },
];
export function alarm(r: Rng, c: Ctx): Synth {
  const a = r.pick(ALARMS);
  const g = namer(c.multi ? a.name : undefined);
  const f = r.chance(0.4) ? r.pick([1000, 2000, 3000, 5000]) : 0;
  const h = r.pick([500, 1000]);
  const ALM = g(a.name), ACK = g('ACK'), HORN = g('HORN'), LAMP = g('H_ALARM');
  const ex = (lang: Lang) => (f ? (lang === 'id' ? `, alarm baru aktif jika kondisi bertahan ${dur(f, 'id', r)}` : `, only after the condition lasts ${dur(f, 'en', r)}`) : '');
  const prompts = pick2(r, [
    `Alarm ${a.id}: horn bunyi dan lampu berkedip (${dur(h, 'id')} nyala/${dur(h, 'id')} mati); tombol ACK mematikan horn dan lampu jadi menyala tetap sampai kondisi normal${ex('id')}.`,
    `buat annunciator ${a.id} dengan acknowledge: belum di-ACK = lampu kedip + horn, sudah ACK = lampu steady, normal = mati${ex('id')}`,
    `sistem alarm ${a.id} pakai buzzer, lampu flash ${dur(h, 'id')}, dan tombol acknowledge${ex('id')}`,
  ], [`${cap(a.en)} alarm: horn and lamp flashing ${dur(h, 'en')} on/off; ACK silences the horn and the lamp stays steady until the condition clears${ex('en')}.`,
    `Alarm annunciator for ${a.en} with acknowledge (flash, steady, off)${ex('en')}.`]);

  const build = (lang: Lang) => {
    const b = new B(lang);
    const al = b.input(ALM, b.L(`Sensor ${a.id}, ON saat alarm`, `${cap(a.en)} sensor, ON in alarm`), 'sensor');
    const ack = b.input(ACK, b.L('Tombol acknowledge', 'Acknowledge button'));
    const m = b.mem(g('M_ALM'), b.L('Alarm aktif', 'Alarm active'));
    const mk = b.mem(g('M_ACK'), b.L('Sudah di-acknowledge', 'Acknowledged'));
    const ta = b.timer(g('T_FLASH_A'), b.L('Kedip fase 1', 'Flash phase 1'));
    const tb = b.timer(g('T_FLASH_B'), b.L('Kedip fase 2', 'Flash phase 2'));
    const horn = b.output(HORN, b.L('Horn alarm', 'Alarm horn'));
    const lamp = b.output(LAMP, b.L('Lampu alarm', 'Alarm lamp'));
    if (f) {
      const td = b.timer(g('T_DELAY'), b.L('Tunda alarm', 'Alarm delay'));
      b.r([NO(al)], [TON(td, f)], b.L('Tunda', 'Delay'), b.L(`Kondisi harus bertahan ${dur(f, 'id')} agar tidak alarm palsu.`, `The condition must last ${dur(f, 'en')} to avoid nuisance alarms.`));
      b.r([NO(td)], [OUT(m)], b.L('Alarm aktif', 'Alarm active'), '');
    } else b.r([NO(al)], [OUT(m)], b.L('Alarm aktif', 'Alarm active'), b.L('Mengikuti sensor.', 'Follows the sensor.'));
    b.r([NO(m), NO(ack)], [SET(mk)], 'ACK', b.L('ACK saat alarm aktif mencatat bahwa operator sudah tahu.', 'ACK during an alarm records that the operator knows.'));
    b.r([NC(m)], [RST(mk)], b.L('Reset ACK', 'Clear ACK'), b.L('Saat kondisi normal, status ACK dihapus untuk alarm berikutnya.', 'When the condition clears, ACK is cleared for the next alarm.'));
    b.r([NO(m), NC(mk), NC(tb)], [TON(ta, h)], b.L('Kedip', 'Flash'), b.L('Osilator berjalan selama alarm belum di-ACK.', 'The oscillator runs while the alarm is not acknowledged.'));
    b.r([NO(ta)], [TON(tb, h)], b.L('Kedip', 'Flash'), '');
    b.r([NO(m), OR(NO(mk), NC(ta))], [OUT(lamp)], b.L('Lampu', 'Lamp'), b.L('Berkedip sebelum ACK, menyala tetap sesudah ACK.', 'Flashes before ACK, steady after ACK.'));
    b.r([NO(m), NC(mk)], [OUT(horn)], 'Horn', b.L('Bunyi sampai di-ACK.', 'Sounds until acknowledged.'));
    return b.project(b.L(`Alarm ${a.id}`, `${cap(a.en)} alarm`), '', 'synth-alarm');
  };

  const ck: Check[] = [idle(HORN, LAMP)];
  if (f) ck.push(set({ [ALM]: true }, f - 300, { [HORN]: false, [LAMP]: false }, 'delay filters short alarms'), wait(300 + h / 2, { [HORN]: true, [LAMP]: true }));
  else ck.push(set({ [ALM]: true }, h / 2, { [HORN]: true, [LAMP]: true }));
  ck.push(wait(h, { [LAMP]: false }, 'flashing'), wait(h, { [LAMP]: true }), ...press(ACK), wait(0, { [HORN]: false, [LAMP]: true }, 'ACK silences, lamp steady'), wait(2 * h, { [LAMP]: true }),
    set({ [ALM]: false }, 50, { [LAMP]: false, [HORN]: false }, 'clears'), set({ [ALM]: true }, f + 100, { [HORN]: true }, 'new alarm sounds again'), set({ [ALM]: false }, 50));

  return {
    family: 'alarm', stem: a.name, key: JSON.stringify(['al', a.name, f, h, prompts]),
    keywords: ['alarm', 'acknowledge', 'ack', 'horn', 'buzzer', 'kedip', 'blink', 'annunciator', ...a.id.split(' '), ...a.en.split(' ')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 7. combinational logic ─────────────────────────────
type Fn = { name: string; n: 2 | 3; f: (v: boolean[]) => boolean; id: string; en: string; ld: (x: string[]) => LogicNode[] };
const FNS: Fn[] = [
  { name: 'AND', n: 2, f: ([a, b]) => a && b, id: 'kedua saklar ON', en: 'both switches are on', ld: ([a, b]) => [NO(a), NO(b)] },
  { name: 'OR', n: 2, f: ([a, b]) => a || b, id: 'salah satu saklar ON', en: 'either switch is on', ld: ([a, b]) => [OR(NO(a), NO(b))] },
  { name: 'XOR', n: 2, f: ([a, b]) => a !== b, id: 'hanya satu saklar yang ON (XOR)', en: 'exactly one switch is on (XOR)', ld: ([a, b]) => [OR([NO(a), NC(b)], [NC(a), NO(b)])] },
  { name: 'NAND', n: 2, f: ([a, b]) => !(a && b), id: 'tidak kedua saklar ON (NAND)', en: 'not both switches are on (NAND)', ld: ([a, b]) => [OR(NC(a), NC(b))] },
  { name: 'NOR', n: 2, f: ([a, b]) => !a && !b, id: 'kedua saklar OFF (NOR)', en: 'both switches are off (NOR)', ld: ([a, b]) => [NC(a), NC(b)] },
  { name: 'XNOR', n: 2, f: ([a, b]) => a === b, id: 'kedua saklar sama posisinya (XNOR)', en: 'both switches are in the same position (XNOR)', ld: ([a, b]) => [OR([NO(a), NO(b)], [NC(a), NC(b)])] },
  { name: 'AND3', n: 3, f: ([a, b, c]) => a && b && c, id: 'ketiga saklar ON', en: 'all three switches are on', ld: ([a, b, c]) => [NO(a), NO(b), NO(c)] },
  { name: 'OR3', n: 3, f: ([a, b, c]) => a || b || c, id: 'minimal satu dari tiga saklar ON', en: 'any of three switches is on', ld: ([a, b, c]) => [OR(NO(a), NO(b), NO(c))] },
  { name: 'MAJ', n: 3, f: (v) => v.filter(Boolean).length >= 2, id: 'minimal dua dari tiga saklar ON (voting 2oo3)', en: 'at least two of three switches are on (2oo3 voting)', ld: ([a, b, c]) => [OR([NO(a), NO(b)], [NO(a), NO(c)], [NO(b), NO(c)])] },
  { name: 'ONE', n: 3, f: (v) => v.filter(Boolean).length === 1, id: 'tepat satu dari tiga saklar ON', en: 'exactly one of three switches is on', ld: ([a, b, c]) => [OR([NO(a), NC(b), NC(c)], [NC(a), NO(b), NC(c)], [NC(a), NC(b), NO(c)])] },
  { name: 'A_BC', n: 3, f: ([a, b, c]) => a && (b || c), id: 'saklar 1 ON dan (saklar 2 atau saklar 3) ON', en: 'switch 1 is on and (switch 2 or switch 3) is on', ld: ([a, b, c]) => [NO(a), OR(NO(b), NO(c))] },
  { name: 'AB_NC', n: 3, f: ([a, b, c]) => (a || b) && !c, id: '(saklar 1 atau saklar 2) ON dan saklar 3 OFF', en: '(switch 1 or switch 2) is on and switch 3 is off', ld: ([a, b, c]) => [OR(NO(a), NO(b)), NC(c)] },
];
export function logic(r: Rng, c: Ctx): Synth {
  const fn = r.pick(FNS);
  const load = r.pick(LOADS.filter((l) => ['LAMP', 'BUZZER', 'PILOT', 'VALVE', 'SIREN', 'HORN'].includes(l.stem)));
  const g = namer(c.multi ? load.stem : undefined);
  const style = r.pick(['S', 'SW', 'IN'] as const);
  const X = Array.from({ length: fn.n }, (_, i) => g(`${style}${i + 1}`));
  const Y = g(load.stem === 'LAMP' || load.stem === 'PILOT' ? `H_${load.stem}` : load.stem);
  const framed: Partial<Record<string, [string[], string[]]>> = {
    XOR: [[`lampu tangga dengan dua saklar tukar (two-way switch): saklar mana pun mengubah keadaan ${load.id}`, `saklar tukar 2 tempat untuk ${load.id}, logika XOR`], [`Two-way (staircase) switching: either switch changes the ${load.en} (XOR).`]],
    AND: [[`${load.id} aktif hanya jika saklar 1 dan saklar 2 sama-sama ON (rangkaian seri)`], [`${cap(load.en)} only when switch 1 and switch 2 are both on (series contacts).`]],
    OR: [[`${load.id} bisa dinyalakan dari saklar 1 atau saklar 2 (rangkaian paralel)`], [`${cap(load.en)} from switch 1 or switch 2 (parallel contacts).`]],
    MAJ: [[`voting 2 dari 3 sensor: ${load.id} aktif jika minimal dua sensor ON`], [`2-out-of-3 voting: ${load.en} on when at least two inputs are on.`]],
  };
  const prompts = pick2(r, [
    ...(framed[fn.name]?.[0] ?? []),
    `${cap(load.id)} menyala jika ${fn.id}.`,
    `buat logika ${fn.name.replace(/3$/, '')} ${fn.n} input: ${load.id} ON kalau ${fn.id}`,
    `program gerbang logika dengan ${fn.n} saklar, output ${load.id} aktif saat ${fn.id}`,
  ], [...(framed[fn.name]?.[1] ?? []), `The ${load.en} is on when ${fn.en}.`, `${fn.n}-input logic: ${load.en} on when ${fn.en}.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const xs = X.map((x, i) => b.input(x, b.L(`Saklar ${i + 1}`, `Switch ${i + 1}`), 'switch'));
    const y = b.output(Y, b.L(cap(load.id), cap(load.en)));
    b.r(fn.ld(xs), [OUT(y)], cap(load[lang]), b.L(`ON jika ${fn.id}.`, `On when ${fn.en}.`));
    return b.project(b.L(`Logika ${fn.name}`, `${fn.name} logic`), '', 'synth-logic');
  };
  const ck: Check[] = [];
  for (let m = 0; m < 1 << fn.n; m++) {
    const v = X.map((_, i) => !!(m & (1 << i)));
    ck.push(set(Object.fromEntries(X.map((x, i) => [x, v[i]])), 20, { [Y]: fn.f(v) }));
  }
  ck.push(set(Object.fromEntries(X.map((x) => [x, false])), 20));
  return {
    family: 'logic', stem: load.stem, key: JSON.stringify(['lg', fn.name, load.stem, style, prompts]),
    keywords: ['logika', 'logic', 'gerbang', 'gate', fn.name.toLowerCase().replace(/3$/, ''), 'saklar', 'switch', ...load.kw],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 8. toggle (impulse relay) ─────────────────────────────
export function toggle(r: Rng, c: Ctx): Synth {
  const n = r.weighted([[1, 5], [2, 3], [3, 2]] as const);
  const rooms = r.sample([{ id: 'ruang tamu', en: 'living room', s: 'LIVING' }, { id: 'dapur', en: 'kitchen', s: 'KITCHEN' }, { id: 'teras', en: 'porch', s: 'PORCH' }, { id: 'gudang', en: 'warehouse', s: 'STORE' }, { id: 'kantor', en: 'office', s: 'OFFICE' }, { id: 'lorong', en: 'hallway', s: 'HALL' }], n);
  const allOff = n > 1 ? r.chance(0.6) : r.chance(0.3);
  const g = namer(c.multi ? 'TGL' : undefined);
  const PB = rooms.map((x) => g(n === 1 ? 'PB' : `PB_${x.s}`)), Y = rooms.map((x) => g(n === 1 ? 'H_LAMP' : `H_${x.s}`)), OFF = g('ALL_OFF');
  const where = (lang: Lang) => list(rooms.map((x) => x[lang]), lang);
  const ex = (lang: Lang) => (allOff ? (lang === 'id' ? '; ada tombol ALL OFF untuk mematikan semua' : '; an ALL OFF button turns everything off') : '');
  const prompts = pick2(r, n === 1 ? [
    `Satu tombol untuk menyalakan dan mematikan lampu (tekan sekali ON, tekan lagi OFF)${ex('id')}.`,
    `toggle lampu pakai 1 push button${ex('id')}`,
    `buat fungsi impulse relay / flip-flop lampu dengan satu tombol${ex('id')}`,
  ] : [
    `Lampu ${where('id')} masing-masing punya satu tombol toggle (tekan ON, tekan lagi OFF)${ex('id')}.`,
    `${n} lampu, tiap lampu 1 tombol on/off bergantian${ex('id')}`,
  ], n === 1 ? [`One push button toggles a lamp: press for on, press again for off${ex('en')}.`] : [`Lamps for the ${where('en')}, each with one toggle button${ex('en')}.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const off = allOff ? b.input(OFF, b.L('Matikan semua', 'All off')) : '';
    rooms.forEach((x, i) => {
      const pb = b.input(PB[i], b.L(`Tombol lampu ${n > 1 ? x.id : ''}`.trim(), `Lamp button ${n > 1 ? x.en : ''}`.trim()));
      const e = b.mem(g(n === 1 ? 'M_EDGE' : `M_EDGE_${x.s}`), b.L('Pulsa tombol', 'Button pulse'));
      const y = b.output(Y[i], b.L(`Lampu ${n > 1 ? x.id : ''}`.trim(), `Lamp ${n > 1 ? x.en : ''}`.trim()));
      b.r([P(pb)], [OUT(e)], b.L('Pulsa', 'Pulse'), b.L('Satu scan saat tombol ditekan.', 'One scan when the button is pressed.'));
      b.r([OR([NO(e), NC(y)], [NC(e), NO(y)]), ...opt(!!off, NC(off))], [OUT(y)], b.L('Toggle', 'Toggle'), b.L('Pulsa membalik keadaan lampu (XOR); selain itu lampu mempertahankan keadaannya.', 'The pulse flips the lamp (XOR); otherwise it keeps its state.'));
    });
    return b.project(b.L('Lampu toggle', 'Toggle lamps'), '', 'synth-toggle');
  };
  const ck: Check[] = [idle(...Y)];
  rooms.forEach((_, i) => ck.push(...press(PB[i]), wait(10, { [Y[i]]: true }, 'press: on'), set({ [PB[i]]: true }, 400, { [Y[i]]: false }, 'press again: off, holding does not flicker'), set({ [PB[i]]: false }, 50, { [Y[i]]: false }), ...press(PB[i]), wait(10, { [Y[i]]: true })));
  if (allOff) ck.push(...press(OFF), wait(10, Object.fromEntries(Y.map((y) => [y, false])), 'all off'));
  return {
    family: 'toggle', stem: 'TGL', key: JSON.stringify(['tg', rooms.map((x) => x.s), allOff, prompts]),
    keywords: ['toggle', 'lampu', 'lamp', 'tombol', 'button', 'flip flop', 'impulse', ...rooms.flatMap((x) => [x.id, x.en])],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 9. two directions ─────────────────────────────
const AXES = [
  { what: { id: 'pintu gerbang', en: 'gate' }, a: { id: 'buka', en: 'open', n: 'OPEN' }, b: { id: 'tutup', en: 'close', n: 'CLOSE' }, stem: 'GATE' },
  { what: { id: 'rolling door', en: 'roller door' }, a: { id: 'naik', en: 'up', n: 'UP' }, b: { id: 'turun', en: 'down', n: 'DOWN' }, stem: 'DOOR' },
  { what: { id: 'konveyor', en: 'conveyor' }, a: { id: 'maju', en: 'forward', n: 'FWD' }, b: { id: 'mundur', en: 'reverse', n: 'REV' }, stem: 'CONV' },
  { what: { id: 'hoist', en: 'hoist' }, a: { id: 'naik', en: 'up', n: 'UP' }, b: { id: 'turun', en: 'down', n: 'DOWN' }, stem: 'HOIST' },
  { what: { id: 'meja geser', en: 'sliding table' }, a: { id: 'kanan', en: 'right', n: 'RIGHT' }, b: { id: 'kiri', en: 'left', n: 'LEFT' }, stem: 'TABLE' },
  { what: { id: 'motor', en: 'motor' }, a: { id: 'putar kanan', en: 'clockwise', n: 'CW' }, b: { id: 'putar kiri', en: 'counter-clockwise', n: 'CCW' }, stem: 'MOTOR' },
  { what: { id: 'winch', en: 'winch' }, a: { id: 'tarik', en: 'pull in', n: 'IN' }, b: { id: 'ulur', en: 'pay out', n: 'OUT' }, stem: 'WINCH' },
];
export function twoWay(r: Rng, c: Ctx): Synth {
  const ax = r.pick(AXES);
  const g = namer(c.multi ? ax.stem : undefined);
  const jog = r.chance(0.2), limits = r.chance(0.5), pbI = !jog && r.chance(0.5), ol = r.chance(0.7), lamps = r.chance(0.3);
  const PA = g(`PB_${ax.a.n}`), PBn = g(`PB_${ax.b.n}`), STOP = g('STOP'), OL = g('OL'), LA = g(`LS_${ax.a.n}`), LB = g(`LS_${ax.b.n}`), KA = g(`KM_${ax.a.n}`), KB = g(`KM_${ax.b.n}`);
  const W = ax.what, A = ax.a, Bd = ax.b;
  const feats = (lang: Lang) => list([
    jog ? (lang === 'id' ? 'jalan hanya selama tombol ditahan' : 'it moves only while the button is held') : (lang === 'id' ? 'tombol STOP' : 'a STOP button'),
    lang === 'id' ? 'interlock agar dua arah tidak aktif bersamaan' : 'an interlock so both directions are never on together',
    ...opt(pbI, lang === 'id' ? 'tekan tombol arah lawan langsung membalik arah (interlock tombol)' : 'pressing the other direction reverses at once (push-button interlock)'),
    ...opt(limits, lang === 'id' ? `limit switch ${A.id} dan ${Bd.id} menghentikan di ujung` : `${A.en} and ${Bd.en} limit switches stop it at the ends`),
    ...opt(ol, lang === 'id' ? 'proteksi overload' : 'overload protection'),
    ...opt(lamps, lang === 'id' ? 'lampu indikator tiap arah' : 'a lamp for each direction'),
  ], lang);
  const prompts = pick2(r, [
    `Kontrol ${W.id} ${A.id}/${Bd.id} dengan ${feats('id')}.`,
    `program ${A.id} ${Bd.id} ${W.id}: ${feats('id')}`,
    `buat ladder ${W.id} dua arah (${A.id} dan ${Bd.id}), ${feats('id')}`,
  ], [`${cap(W.en)} ${A.en}/${Bd.en} control with ${feats('en')}.`, `Two-direction ${W.en} (${A.en} and ${Bd.en}): ${feats('en')}.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const pa = b.input(PA, b.L(`Tombol ${A.id}`, `${cap(A.en)} button`)), pb = b.input(PBn, b.L(`Tombol ${Bd.id}`, `${cap(Bd.en)} button`));
    const sp = jog ? '' : b.input(STOP, b.L('Tombol stop', 'Stop button'));
    const olT = ol ? b.input(OL, b.L('Overload, ON saat trip', 'Overload, ON when tripped'), 'switch') : '';
    const la = limits ? b.input(LA, b.L(`Limit ${A.id}, ON di ujung`, `${cap(A.en)} limit, ON at the end`), 'sensor') : '';
    const lb = limits ? b.input(LB, b.L(`Limit ${Bd.id}, ON di ujung`, `${cap(Bd.en)} limit, ON at the end`), 'sensor') : '';
    const ka = b.output(KA, b.L(`Kontaktor ${A.id}`, `${cap(A.en)} contactor`)), kb = b.output(KB, b.L(`Kontaktor ${Bd.id}`, `${cap(Bd.en)} contactor`));
    const side = (p: string, q: string, lim: string, k_: string, other: string, d: { id: string; en: string }) => {
      const hold = jog ? [NO(p), NC(q)] : [OR(NO(p), NO(k_)), NC(sp), ...opt(pbI, NC(q))];
      b.r([...hold, ...opt(!!olT, NC(olT)), ...opt(!!lim, NC(lim)), NC(other)], [OUT(k_)], cap(d[lang]),
        b.L(`${jog ? 'Jalan selama tombol ditahan' : 'Pengunci'}; kontak NC kontaktor lawan sebagai interlock${lim ? ', berhenti di limit' : ''}.`, `${jog ? 'Runs while held' : 'Latched'}; the other contactor's NC contact interlocks${lim ? ', stops at the limit' : ''}.`));
    };
    side(pa, pb, la, ka, kb, A); side(pb, pa, lb, kb, ka, Bd);
    if (lamps) { b.r([NO(ka)], [OUT(b.output(g(`H_${A.n}`), b.L(`Lampu ${A.id}`, `${cap(A.en)} lamp`)))], b.L('Lampu', 'Lamp'), ''); b.r([NO(kb)], [OUT(b.output(g(`H_${Bd.n}`), b.L(`Lampu ${Bd.id}`, `${cap(Bd.en)} lamp`)))], b.L('Lampu', 'Lamp'), ''); }
    return b.project(b.L(`${cap(W.id)} ${A.id}/${Bd.id}`, `${cap(W.en)} ${A.en}/${Bd.en}`), '', 'synth-twoway');
  };
  const HA = g(`H_${ax.a.n}`), HB = g(`H_${ax.b.n}`);
  const ck: Check[] = [idle(KA, KB, ...(lamps ? [HA, HB] : []))];
  if (jog) ck.push(set({ [PA]: true }, 50, { [KA]: true, ...(lamps ? { [HA]: true, [HB]: false } : {}) }), set({ [PA]: false }, 50, { [KA]: false }, 'stops on release'), set({ [PBn]: true }, 50, { [KB]: true, ...(lamps ? { [HB]: true, [HA]: false } : {}) }), set({ [PA]: true }, 50, { [KA]: false }, 'both pressed: interlock'), set({ [PA]: false, [PBn]: false }, 50, { [KA]: false, [KB]: false }));
  else {
    ck.push(...press(PA), wait(10, { [KA]: true, [KB]: false, ...(lamps ? { [HA]: true, [HB]: false } : {}) }), ...press(PBn));
    ck.push(pbI ? wait(10, { [KA]: false, [KB]: true }, 'push-button interlock reverses') : wait(10, { [KA]: true, [KB]: false }, 'interlock blocks the other way'));
    ck.push(...press(STOP), wait(10, { [KA]: false, [KB]: false }), ...press(PBn), wait(10, { [KB]: true, ...(lamps ? { [HB]: true, [HA]: false } : {}) }), ...press(STOP), wait(10, { [KB]: false }));
  }
  if (limits) ck.push(...(jog ? [set({ [PA]: true }, 50, { [KA]: true }), set({ [LA]: true }, 50, { [KA]: false }, 'limit stops it'), set({ [PA]: false }, 20)] : [...press(PA), wait(10, { [KA]: true }), set({ [LA]: true }, 50, { [KA]: false }, 'limit stops it'), ...press(PA), wait(10, { [KA]: false }, 'cannot pass the limit')]),
    ...(jog ? [set({ [PBn]: true }, 50, { [KB]: true }, 'can leave the limit the other way'), set({ [PBn]: false, [LA]: false }, 50)] : [...press(PBn), wait(10, { [KB]: true }, 'can leave the limit the other way'), set({ [LA]: false }, 20), ...press(STOP)]));
  if (ol) ck.push(...(jog ? [set({ [PA]: true }, 50, { [KA]: true }), set({ [OL]: true }, 50, { [KA]: false }, 'overload'), set({ [PA]: false, [OL]: false }, 50)] : [...press(PA), wait(10, { [KA]: true }), set({ [OL]: true }, 50, { [KA]: false }, 'overload'), set({ [OL]: false }, 50, { [KA]: false })]));
  return {
    family: 'twoway', stem: ax.stem, key: JSON.stringify(['tw', ax.stem, jog, limits, pbI, ol, lamps, prompts]),
    keywords: ['interlock', 'forward', 'reverse', 'maju', 'mundur', W.id, W.en, A.id, A.en, Bd.id, Bd.en, ...opt(limits, 'limit'), ...opt(jog, 'jog'), ...opt(ol, 'overload')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 10. tank with level switches ─────────────────────────────
export function tank(r: Rng, c: Ctx): Synth {
  const drain = r.chance(0.35), sump = !drain && r.chance(0.4), ovf = r.chance(0.3), auto = r.chance(0.4);
  const where = r.pick([{ id: 'toren', en: 'roof tank' }, { id: 'tangki', en: 'tank' }, { id: 'bak penampung', en: 'collecting basin' }, { id: 'sumur resapan', en: 'sump pit' }]);
  const g = namer(c.multi ? 'TANK' : undefined);
  const LO = g('LS_LOW'), HI = g('LS_HIGH'), SUMP = g('LS_SUMP'), OVF = g('LS_OVERFLOW'), AUTO = g('AUTO'), PUMP = g(drain ? 'KM_DRAIN' : 'KM_PUMP'), AL = g('H_OVERFLOW');
  const ex = (lang: Lang) => list([...opt(sump, lang === 'id' ? 'pompa tidak boleh jalan jika bak sumber kosong (proteksi dry run)' : 'the pump must not run if the supply sump is empty (dry-run protection)'),
    ...opt(ovf, lang === 'id' ? 'lampu alarm jika sensor overflow aktif' : 'an alarm lamp when the overflow sensor is on'), ...opt(auto, lang === 'id' ? 'hanya bekerja saat saklar AUTO ON' : 'only when the AUTO switch is on')], lang);
  const exs = (lang: Lang) => (ex(lang) ? `; ${ex(lang)}` : '');
  const rule = (lang: Lang) => drain
    ? (lang === 'id' ? `pompa kuras ON saat air mencapai pelampung atas dan OFF saat di bawah pelampung bawah` : `drain pump on when water reaches the high switch, off below the low switch`)
    : (lang === 'id' ? `pompa ON saat air di bawah pelampung bawah dan OFF saat mencapai pelampung atas` : `pump on when the water is below the low switch, off when it reaches the high switch`);
  const prompts = pick2(r, [
    `Kontrol ${where.id} dengan dua level switch (bawah dan atas): ${rule('id')}${exs('id')}.`,
    `${rule('id')} untuk ${where.id}${exs('id')}`,
    `otomatisasi pompa ${where.id} pakai pelampung low dan high${exs('id')}`,
  ], [`${cap(where.en)} with low and high level switches: ${rule('en')}${exs('en')}.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const lo = b.input(LO, b.L('Level switch bawah, ON jika terendam', 'Low level switch, ON when wet'), 'sensor');
    const hi = b.input(HI, b.L('Level switch atas, ON jika terendam', 'High level switch, ON when wet'), 'sensor');
    const su = sump ? b.input(SUMP, b.L('Air di bak sumber ada', 'Water in supply sump'), 'sensor') : '';
    const ov = ovf ? b.input(OVF, b.L('Sensor overflow', 'Overflow sensor'), 'sensor') : '';
    const au = auto ? b.input(AUTO, b.L('Saklar AUTO', 'AUTO switch'), 'switch') : '';
    const p = b.output(PUMP, b.L(drain ? 'Pompa kuras' : 'Pompa pengisi', drain ? 'Drain pump' : 'Fill pump'));
    b.r([drain ? OR(NO(hi), NO(p)) : OR(NC(lo), NO(p)), drain ? NO(lo) : NC(hi), ...opt(!!su, NO(su)), ...opt(!!au, NO(au))], [OUT(p)], b.L('Pompa', 'Pump'),
      drain ? b.L('Mulai saat level atas, mengunci sampai level bawah kering.', 'Starts at the high switch, holds until the low switch is dry.') : b.L('Mulai saat level bawah kering, mengunci sampai level atas terendam.', 'Starts when the low switch is dry, holds until the high switch is wet.'));
    if (ovf) b.r([NO(ov)], [OUT(b.output(AL, b.L('Lampu overflow', 'Overflow lamp')))], 'Overflow', '');
    return b.project(b.L(`Pompa ${where.id}`, `${cap(where.en)} pump`), '', 'synth-tank');
  };
  const ck: Check[] = [set({ ...(sump ? { [SUMP]: true } : {}), ...(auto ? { [AUTO]: true } : {}) }, 20)];
  if (!drain) ck.push(wait(20, { [PUMP]: true }, 'empty: fill'), set({ [LO]: true }, 50, { [PUMP]: true }, 'keeps filling'), set({ [HI]: true }, 50, { [PUMP]: false }, 'full: stop'), set({ [HI]: false }, 50, { [PUMP]: false }, 'no restart until low'), set({ [LO]: false }, 50, { [PUMP]: true }));
  else ck.push(wait(20, { [PUMP]: false }), set({ [LO]: true }, 50, { [PUMP]: false }), set({ [HI]: true }, 50, { [PUMP]: true }, 'high: drain'), set({ [HI]: false }, 50, { [PUMP]: true }, 'keeps draining'), set({ [LO]: false }, 50, { [PUMP]: false }, 'low dry: stop'));
  if (sump) ck.push(set({ [LO]: false, [HI]: false }, 20), set({ [SUMP]: false }, 50, { [PUMP]: false }, 'dry-run protection'), set({ [SUMP]: true }, 50, { [PUMP]: true }));
  if (auto) ck.push(set({ [LO]: !!drain, [HI]: !!drain }, 30, { [PUMP]: true }), set({ [AUTO]: false }, 30, { [PUMP]: false }, 'AUTO off'));
  if (ovf) ck.push(set({ [OVF]: true }, 20, { [AL]: true }), set({ [OVF]: false }, 20, { [AL]: false }));
  return {
    family: 'tank', stem: 'TANK', key: JSON.stringify(['tk', drain, sump, ovf, auto, where.en, prompts]),
    keywords: ['level', 'pelampung', 'float', 'tank', 'tangki', 'pompa', 'pump', where.id, where.en, ...opt(drain, 'drain'), ...opt(sump, 'dry run'), ...opt(ovf, 'overflow')],
    prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 11. traffic light ─────────────────────────────
export function traffic(r: Rng, c: Ctx): Synth {
  const gT = r.pick([5000, 8000, 10000, 15000, 20000]), yT = r.pick([2000, 3000, 4000]), rT = r.pick([5000, 8000, 10000, 15000]);
  const g = namer(c.multi ? 'TL' : undefined);
  const RUN = g('RUN'), G = g('L_GREEN'), Yl = g('L_YELLOW'), R = g('L_RED');
  const prompts = pick2(r, [
    `Lampu lalu lintas satu arah: hijau ${dur(gT, 'id', r)}, kuning ${dur(yT, 'id', r)}, merah ${dur(rT, 'id', r)}, berulang selama saklar RUN ON.`,
    `traffic light hijau-kuning-merah (${dur(gT, 'id')}/${dur(yT, 'id')}/${dur(rT, 'id')}) pakai timer`,
    `buat siklus lampu merah kuning hijau, H ${dur(gT, 'id')} K ${dur(yT, 'id')} M ${dur(rT, 'id')}`,
  ], [`Single traffic light: green ${dur(gT, 'en', r)}, yellow ${dur(yT, 'en', r)}, red ${dur(rT, 'en', r)}, repeating while RUN is on.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const run = b.input(RUN, b.L('Saklar operasi', 'Run switch'), 'switch');
    const t1 = b.timer(g('T_GREEN'), b.L('Waktu hijau', 'Green time')), t2 = b.timer(g('T_YELLOW'), b.L('Waktu kuning', 'Yellow time')), t3 = b.timer(g('T_RED'), b.L('Waktu merah', 'Red time'));
    const gr = b.output(G, b.L('Lampu hijau', 'Green')), ye = b.output(Yl, b.L('Lampu kuning', 'Yellow')), re = b.output(R, b.L('Lampu merah', 'Red'));
    b.r([NO(run), NC(t3)], [TON(t1, gT)], b.L('Hijau', 'Green'), b.L('Fase hijau; timer merah yang selesai memulai siklus lagi.', 'Green phase; the red timer finishing restarts the cycle.'));
    b.r([NO(t1)], [TON(t2, yT)], b.L('Kuning', 'Yellow'), '');
    b.r([NO(t2)], [TON(t3, rT)], b.L('Merah', 'Red'), '');
    b.r([NO(run), NC(t1)], [OUT(gr)], b.L('Lampu hijau', 'Green lamp'), '');
    b.r([NO(t1), NC(t2)], [OUT(ye)], b.L('Lampu kuning', 'Yellow lamp'), '');
    b.r([NO(t2)], [OUT(re)], b.L('Lampu merah', 'Red lamp'), '');
    return b.project(b.L('Lampu lalu lintas', 'Traffic light'), '', 'synth-traffic');
  };
  const st = (gg: boolean, yy: boolean, rr: boolean) => ({ [G]: gg, [Yl]: yy, [R]: rr });
  const ck: Check[] = [idle(G, Yl, R), set({ [RUN]: true }, gT / 2, st(true, false, false)), wait(gT / 2 + yT / 2, st(false, true, false)), wait(yT / 2 + rT / 2, st(false, false, true)), wait(rT / 2 + gT / 2, st(true, false, false), 'repeats'), set({ [RUN]: false }, 30, st(false, false, false))];
  return {
    family: 'traffic', stem: 'TL', key: JSON.stringify(['tl', gT, yT, rT, prompts]),
    keywords: ['traffic', 'lalu lintas', 'merah', 'kuning', 'hijau', 'red', 'yellow', 'green', 'timer'], prompts, build, checks: stable(ck),
  };
}

// ───────────────────────────── 12. duty/standby pumps ─────────────────────────────
export function duty(r: Rng, c: Ctx): Synth {
  const dem = r.pick([{ id: 'pressure switch (tekanan rendah)', en: 'low-pressure switch', n: 'PS_LOW' }, { id: 'pelampung (level tinggi)', en: 'high level float', n: 'FLOAT_HI' }, { id: 'saklar permintaan', en: 'demand switch', n: 'DEMAND' }]);
  const g = namer(c.multi ? 'DUTY' : undefined);
  const D = g(dem.n), OA = g('OL_A'), OB = g('OL_B'), PA = g('KM_PUMP_A'), PB = g('KM_PUMP_B');
  const prompts = pick2(r, [
    `Dua pompa bergantian (lead/lag): setiap kali ${dem.id} aktif, pompa yang jalan bergantian A lalu B; jika pompa yang mendapat giliran overload, pompa satunya mengambil alih.`,
    `pompa A dan B gantian tiap siklus, dipicu ${dem.id}, ada backup kalau salah satu trip`,
    `alternating pump: giliran berganti setiap ${dem.id} OFF, overload pompa → pindah ke pompa lain`,
  ], [`Two duty/standby pumps alternating on each demand from the ${dem.en}; if the pump whose turn it is trips, the other one takes over.`]);
  const build = (lang: Lang) => {
    const b = new B(lang);
    const d = b.input(D, b.L(`Permintaan: ${dem.id}`, `Demand: ${dem.en}`), 'sensor');
    const oa = b.input(OA, b.L('Overload pompa A, ON saat trip', 'Pump A overload, ON when tripped'), 'switch');
    const ob = b.input(OB, b.L('Overload pompa B, ON saat trip', 'Pump B overload, ON when tripped'), 'switch');
    const e = b.mem(g('M_EDGE'), b.L('Akhir siklus', 'End of cycle'));
    const sel = b.mem(g('M_SEL_B'), b.L('Giliran pompa B', 'Pump B turn'));
    const pa = b.output(PA, b.L('Pompa A', 'Pump A')), pb = b.output(PB, b.L('Pompa B', 'Pump B'));
    b.r([N(d)], [OUT(e)], b.L('Akhir siklus', 'End of cycle'), b.L('Satu scan saat permintaan selesai.', 'One scan when the demand ends.'));
    b.r([OR([NO(e), NC(sel)], [NC(e), NO(sel)])], [OUT(sel)], b.L('Ganti giliran', 'Swap turn'), b.L('Setiap akhir siklus giliran dibalik.', 'Each end of cycle flips the turn.'));
    b.r([NO(d), NC(oa), OR(NC(sel), NO(ob))], [OUT(pa)], b.L('Pompa A', 'Pump A'), b.L('Jalan saat permintaan dan gilirannya, atau saat pompa B trip.', 'Runs on demand when it is its turn, or when pump B is tripped.'));
    b.r([NO(d), NC(ob), OR(NO(sel), NO(oa))], [OUT(pb)], b.L('Pompa B', 'Pump B'), b.L('Jalan saat permintaan dan gilirannya, atau saat pompa A trip.', 'Runs on demand when it is its turn, or when pump A is tripped.'));
    return b.project(b.L('Pompa bergantian', 'Alternating pumps'), '', 'synth-duty');
  };
  const ck: Check[] = [idle(PA, PB), set({ [D]: true }, 50, { [PA]: true, [PB]: false }), set({ [D]: false }, 50, { [PA]: false, [PB]: false }), set({ [D]: true }, 50, { [PA]: false, [PB]: true }, 'alternates'),
    set({ [D]: false }, 50), set({ [D]: true }, 50, { [PA]: true, [PB]: false }), set({ [OA]: true }, 50, { [PA]: false, [PB]: true }, 'standby takes over'), set({ [OA]: false, [D]: false }, 50)];
  return {
    family: 'duty', stem: 'DUTY', key: JSON.stringify(['dt', dem.n, prompts]),
    keywords: ['pompa', 'pump', 'bergantian', 'alternate', 'lead lag', 'duty', 'standby', 'backup', 'overload'], prompts, build, checks: stable(ck),
  };
}

export const FAMILIES: { name: string; count: number; gen: (r: Rng, c: Ctx) => Synth }[] = [
  { name: 'motor', count: 450, gen: motor },
  { name: 'sequence', count: 300, gen: sequence },
  { name: 'timer', count: 400, gen: timerFn },
  { name: 'counter', count: 200, gen: counter },
  { name: 'analog', count: 300, gen: analog },
  { name: 'alarm', count: 150, gen: alarm },
  { name: 'logic', count: 120, gen: logic },
  { name: 'toggle', count: 80, gen: toggle },
  { name: 'twoway', count: 300, gen: twoWay },
  { name: 'tank', count: 150, gen: tank },
  { name: 'traffic', count: 100, gen: traffic },
  { name: 'duty', count: 30, gen: duty },
];
