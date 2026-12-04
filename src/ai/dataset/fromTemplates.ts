import { defaults, templateById, type Params } from '../../templates';
import { press, type Check, type DatasetEntry } from './types';

/** Template-backed entries: each template × a few parameter sets, with prompts written the way people ask. */
interface Variant { params: Params; id: string[]; en: string[]; checks: (p: Params) => Check[] }

const T = (id: string, keywords: string[], variants: Variant[]): DatasetEntry[] =>
  variants.map((v, i) => {
    const t = templateById(id)!;
    const params = { ...defaults(t), ...v.params };
    return {
      id: `${id}-${i + 1}`,
      source: 'template',
      keywords,
      prompts: { id: v.id, en: v.en },
      build: (lang) => t.build(params, lang),
      checks: v.checks(params),
    };
  });

const s = (p: Params, k: string) => Number(p[k]) * 1000;

export const TEMPLATE_ENTRIES: DatasetEntry[] = [
  ...T('dol', ['motor', 'start', 'stop', 'dol', 'self holding', 'pengunci', 'overload', 'kontaktor'], [
    {
      params: { lamps: true },
      id: ['Buat program start stop motor dengan self holding dan proteksi overload, plus lampu jalan dan lampu trip', 'motor DOL start stop ada lampu indikatornya', 'tolong bikinin ladder motor 1 tombol start 1 tombol stop sama TOR'],
      en: ['Motor start/stop with self-holding, overload protection, run lamp and trip lamp', 'DOL motor starter with indicator lamps'],
      checks: () => [...press('START', 'START latches KM1'), { wait: 200, expect: { KM1: true, H_RUN: true } }, ...press('STOP'), { wait: 50, expect: { KM1: false } },
        ...press('START'), { do: { OL: true }, wait: 50, expect: { KM1: false, H_TRIP: true }, why: 'overload trips the motor' }],
    },
    {
      params: { lamps: false },
      id: ['Rangkaian pengunci motor sederhana: START, STOP, overload, satu kontaktor', 'start stop motor paling dasar'],
      en: ['Simplest latching motor circuit: START, STOP, overload, one contactor'],
      checks: () => [...press('START'), { wait: 100, expect: { KM1: true } }, { do: { OL: true }, wait: 50, expect: { KM1: false } }, { do: { OL: false }, wait: 50, expect: { KM1: false }, why: 'no automatic restart after reset' }],
    },
  ]),
  ...T('star-delta', ['star', 'delta', 'bintang', 'segitiga', 'motor', 'timer', 'interlock', 'y-d', 'starter'], [
    {
      params: { starTime: 6, gapMs: 100 },
      id: ['Star delta starter, bintang 6 detik lalu pindah segitiga, pakai interlock', 'buat program star delta motor 3 fasa', 'rangkaian bintang segitiga otomatis dengan timer'],
      en: ['Star-delta starter, 6 s in star then delta, with interlock', 'Wye-delta motor starter with timer and interlocks'],
      checks: (p) => [...press('START'), { wait: 100, expect: { KM_MAIN: true, KM_STAR: true, KM_DELTA: false, H_RUN: true } },
        { wait: s(p, 'starTime') + 300, expect: { KM_STAR: false, KM_DELTA: true }, why: 'delta after the star time' }, ...press('STOP'), { wait: 50, expect: { KM_MAIN: false, KM_DELTA: false, H_RUN: false } },
        ...press('START'), { do: { OL: true }, wait: 50, expect: { KM_MAIN: false, KM_STAR: false, H_TRIP: true }, why: 'overload trips' }, { do: { OL: false }, wait: 50, expect: { KM_MAIN: false, H_TRIP: false } }],
    },
    {
      params: { starTime: 10, gapMs: 200, lamps: false },
      id: ['star delta 10 detik, jeda perpindahan 200 ms, tanpa lampu', 'motor pompa besar start bintang 10 s'],
      en: ['Star-delta with 10 s star time and 200 ms changeover gap, no lamps'],
      checks: (p) => [...press('START'), { wait: s(p, 'starTime') - 500, expect: { KM_STAR: true } }, { wait: 1000, expect: { KM_DELTA: true, KM_STAR: false } }],
    },
  ]),
  ...T('fwd-rev', ['forward', 'reverse', 'maju', 'mundur', 'putar balik', 'interlock', 'motor', 'kanan kiri'], [
    {
      params: { pbInterlock: true, lamps: true },
      id: ['Motor forward reverse dengan interlock kontaktor dan tombol', 'program putar kanan putar kiri motor', 'motor bolak balik, tombol maju, mundur, stop'],
      en: ['Forward/reverse motor with contactor and push-button interlock', 'Reversing motor starter with FWD, REV and STOP buttons'],
      checks: () => [...press('FWD'), { wait: 100, expect: { KM_FWD: true, KM_REV: false, H_FWD: true, H_REV: false } }, ...press('REV'), { wait: 100, expect: { KM_FWD: false, H_FWD: false }, why: 'REV cuts FWD first' },
        ...press('STOP'), ...press('REV'), { wait: 100, expect: { KM_REV: true, KM_FWD: false, H_REV: true } }, ...press('STOP'), { wait: 50, expect: { KM_REV: false, H_REV: false } }],
    },
  ]),
  ...T('sequential', ['sequential', 'berurutan', 'motor', 'conveyor', 'jeda', 'delay', 'urut', 'satu per satu'], [
    {
      params: { motors: 3, delay: 5 },
      id: ['3 motor hidup berurutan jeda 5 detik, satu tombol stop matikan semua', 'sequential start 3 conveyor'],
      en: ['Three motors starting in sequence 5 s apart, one STOP stops all'],
      checks: (p) => [...press('START'), { wait: 200, expect: { KM1: true, KM2: false } }, { wait: s(p, 'delay'), expect: { KM2: true, KM3: false } }, { wait: s(p, 'delay'), expect: { KM3: true } }, ...press('STOP'), { wait: 50, expect: { KM1: false, KM2: false, KM3: false } }],
    },
    {
      params: { motors: 5, delay: 2 },
      id: ['5 motor menyala satu-satu tiap 2 detik', 'urutan start lima motor dengan jeda 2 s dan overload'],
      en: ['Five motors starting one after another every 2 s'],
      checks: () => [...press('START'), { wait: 200, expect: { KM1: true, KM2: false } }, { wait: 2000, expect: { KM2: true, KM3: false } }, { wait: 2000, expect: { KM3: true, KM4: false } },
        { wait: 2000, expect: { KM4: true, KM5: false } }, { wait: 2000, expect: { KM5: true } }, ...press('STOP'), { wait: 50, expect: { KM1: false, KM2: false, KM3: false, KM4: false, KM5: false } }],
    },
  ]),
  ...T('jog', ['jog', 'jogging', 'inching', 'motor', 'run'], [
    {
      params: {},
      id: ['motor dengan mode jogging dan jalan terus', 'tombol jog (selama ditekan) dan tombol start biasa'],
      en: ['Motor with jog (runs while held) and continuous run'],
      checks: () => [{ do: { JOG: true }, wait: 200, expect: { KM1: true } }, { do: { JOG: false }, wait: 50, expect: { KM1: false } }, ...press('START'), { wait: 50, expect: { KM1: true } }],
    },
  ]),
  ...T('conveyor-count', ['conveyor', 'counter', 'hitung', 'batch', 'produk', 'sensor', 'packaging'], [
    {
      params: { batch: 10 },
      id: ['conveyor berhenti otomatis setelah 10 produk lewat sensor', 'hitung produk di conveyor, batch 10, ada reset'],
      en: ['Conveyor stops automatically after 10 products pass the sensor'],
      checks: (p) => [...press('SENSOR'), ...press('START'), { wait: 20, expect: { MOTOR: true } }, ...Array.from({ length: Number(p.batch) - 1 }, () => press('SENSOR')).flat(), { wait: 50, expect: { MOTOR: true, H_FULL: false }, why: 'products only count while running' },
        ...press('SENSOR'), { wait: 50, expect: { MOTOR: false, H_FULL: true } }, ...press('START'), { wait: 50, expect: { MOTOR: false }, why: 'no restart while the batch is full' },
        ...press('RESET'), { wait: 50, expect: { H_FULL: false, MOTOR: false } }, ...press('START'), { wait: 50, expect: { MOTOR: true } }, ...press('STOP'), { wait: 50, expect: { MOTOR: false } }],
    },
    {
      params: { batch: 24 },
      id: ['penghitung kardus isi 24, lampu penuh, tombol reset'],
      en: ['Box counter of 24 with full lamp and reset button'],
      checks: () => [...press('START'), ...Array.from({ length: 23 }, () => press('SENSOR')).flat(), { wait: 50, expect: { MOTOR: true } }, ...press('SENSOR'), { wait: 50, expect: { MOTOR: false } }],
    },
  ]),
  ...T('tank-level', ['tangki', 'tank', 'level', 'pompa', 'pump', 'pelampung', 'float', 'histeresis'], [
    {
      params: { alarm: true },
      id: ['pompa air otomatis dengan sensor level bawah dan atas', 'kontrol level tangki, pompa isi sampai penuh, alarm kosong', 'toren air otomatis pakai 2 pelampung'],
      en: ['Automatic water pump with low and high level switches', 'Tank fill control with empty alarm'],
      checks: () => [{ do: { AUTO: true, LS_LOW: false, LS_HIGH: false }, wait: 50, expect: { PUMP: true, H_LOW: true } },
        { do: { LS_LOW: true }, wait: 50, expect: { PUMP: true }, why: 'keeps filling between switches' }, { do: { LS_HIGH: true }, wait: 50, expect: { PUMP: false } },
        { do: { LS_HIGH: false }, wait: 50, expect: { PUMP: false }, why: 'stays off until the low switch' }],
    },
  ]),
  ...T('mixing', ['mixing', 'aduk', 'mixer', 'tangki', 'batch', 'sequence', 'valve', 'kuras'], [
    {
      params: { mix: 10 },
      id: ['tangki mixing: isi sampai penuh, aduk 10 detik, lalu kuras', 'urutan isi aduk buang dengan set reset'],
      en: ['Mixing tank: fill until full, mix 10 s, then drain'],
      checks: (p) => [...press('START'), { wait: 50, expect: { V_IN: true } }, { do: { LS_HIGH: true, LS_LOW: true }, wait: 50, expect: { V_IN: false, MIXER: true } },
        { wait: s(p, 'mix') + 100, expect: { MIXER: false, V_OUT: true } }, { do: { LS_HIGH: false, LS_LOW: false }, wait: 50, expect: { V_OUT: false } }],
    },
  ]),
  ...T('filling', ['botol', 'bottle', 'filling', 'isi', 'conveyor', 'nozzle', 'valve'], [
    {
      params: { fill: 3 },
      id: ['mesin pengisian botol, conveyor berhenti saat botol terdeteksi lalu isi 3 detik', 'filling botol otomatis'],
      en: ['Bottle filler: conveyor stops at a bottle, fills for 3 s, moves on'],
      checks: (p) => [...press('START'), { wait: 50, expect: { CONVEYOR: true } }, { do: { BOTTLE: true }, wait: 50, expect: { CONVEYOR: false, V_FILL: true } },
        { wait: s(p, 'fill') - 300, expect: { V_FILL: true, CONVEYOR: false } }, { wait: 500, expect: { V_FILL: false, CONVEYOR: true } },
        { wait: s(p, 'fill') + 500, expect: { V_FILL: false, CONVEYOR: true }, why: 'the same bottle is not filled twice' }, { do: { BOTTLE: false }, wait: 200 },
        { do: { BOTTLE: true }, wait: 50, expect: { V_FILL: true, CONVEYOR: false }, why: 'next bottle' }, ...press('STOP'), { wait: 50, expect: { V_FILL: false, CONVEYOR: false } }],
    },
  ]),
  ...T('traffic', ['traffic', 'lampu lalu lintas', 'perempatan', 'merah', 'kuning', 'hijau', 'timer'], [
    {
      params: { green: 10, yellow: 3 },
      id: ['lampu lalu lintas perempatan 2 arah, hijau 10 detik kuning 3 detik', 'traffic light simpang empat'],
      en: ['Two-way intersection traffic light, 10 s green, 3 s yellow'],
      checks: (p) => {
        const st = (ag: boolean, ay: boolean, ar: boolean, bg: boolean, by: boolean, br: boolean) => ({ A_GREEN: ag, A_YELLOW: ay, A_RED: ar, B_GREEN: bg, B_YELLOW: by, B_RED: br });
        return [{ do: { RUN: true }, wait: 200, expect: st(true, false, false, false, false, true) }, { wait: s(p, 'green'), expect: st(false, true, false, false, false, true) },
          { wait: s(p, 'yellow'), expect: st(false, false, true, true, false, false) }, { wait: s(p, 'green'), expect: st(false, false, true, false, true, false) },
          { wait: s(p, 'yellow'), expect: st(true, false, false, false, false, true), why: 'the cycle repeats' }, { do: { RUN: false }, wait: 100, expect: st(false, false, false, false, false, false) }];
      },
    },
  ]),
  ...T('parking', ['parkir', 'parking', 'counter', 'kapasitas', 'penuh', 'compare', 'mobil'], [
    {
      params: { cap: 20 },
      id: ['penghitung mobil parkir kapasitas 20, lampu PENUH, palang tidak buka saat penuh', 'counter parkiran masuk keluar'],
      en: ['Car park counter, capacity 20, FULL sign and gate lock'],
      checks: () => [{ do: { SENS_IN: true }, wait: 500 }, { do: { SENS_IN: false }, wait: 50, expect: { COUNT: 1, GATE_OPEN: true }, why: 'a car standing on the sensor counts once' }, ...Array.from({ length: 19 }, () => press('SENS_IN')).flat(), { wait: 50, expect: { H_FULL: true, GATE_OPEN: false, COUNT: 20 } }, ...press('SENS_IN'), { wait: 50, expect: { COUNT: 20 }, why: 'never above capacity' }, ...press('SENS_OUT'), { wait: 50, expect: { H_FULL: false, GATE_OPEN: true, COUNT: 19 } }, ...press('RESET'), { wait: 50, expect: { COUNT: 0 } }, ...press('SENS_OUT'), { wait: 50, expect: { COUNT: 0 }, why: 'never below zero' }],
    },
  ]),
  ...T('stair-light', ['lampu tangga', 'stair', 'toggle', 'dua tombol', 'otomatis mati', 'timer'], [
    {
      params: { auto: 60 },
      id: ['lampu tangga dengan dua tombol, tekan sekali nyala tekan lagi mati, mati sendiri 60 detik', 'saklar tukar pakai PLC'],
      en: ['Stair light with two buttons: press to toggle, auto off after 60 s'],
      checks: (p) => [...press('PB_DOWN'), { wait: 50, expect: { LAMP: true } }, ...press('PB_UP'), { wait: 50, expect: { LAMP: false } },
        { do: { PB_UP: true }, wait: 500, expect: { LAMP: true }, why: 'a held button toggles once' }, { do: { PB_UP: false }, wait: 50, expect: { LAMP: true } },
        { wait: s(p, 'auto') - 1000, expect: { LAMP: true } }, { wait: 800, expect: { LAMP: false }, why: 'auto off' }],
    },
  ]),
  ...T('alarm', ['alarm', 'acknowledge', 'buzzer', 'kedip', 'blink', 'reset', 'gangguan'], [
    {
      params: { blink: 500 },
      id: ['alarm dengan buzzer dan lampu kedip, tombol ACK mematikan buzzer, RESET setelah normal', 'annunciator sederhana'],
      en: ['Alarm with buzzer and flashing lamp, ACK silences, RESET once cleared'],
      checks: () => [{ do: { FAULT: true }, wait: 100, expect: { BUZZER: true } }, { do: { FAULT: false }, wait: 100, expect: { BUZZER: true }, why: 'the alarm stays latched' }, ...press('ACK'),
        { wait: 50, expect: { BUZZER: false, H_ALARM: true } }, { wait: 250, expect: { H_ALARM: true }, why: 'steady after ACK' }, { wait: 250, expect: { H_ALARM: true } },
        ...press('RESET'), { wait: 50, expect: { H_ALARM: false, BUZZER: false } }, { do: { FAULT: true }, wait: 100, expect: { BUZZER: true } }, ...press('ACK'), { wait: 50, expect: { BUZZER: false, H_ALARM: true } }, ...press('RESET'), { wait: 50, expect: { H_ALARM: true }, why: 'no reset while the fault is present' }, { do: { FAULT: false }, wait: 50 }, ...press('RESET'), { wait: 50, expect: { H_ALARM: false } }],
    },
  ]),
  ...T('analog-level', ['analog', 'level', 'tangki', '4-20ma', 'persen', 'setpoint', 'pompa', 'sensor level'], [
    {
      params: { raw: 4000, low: 30, high: 80 },
      id: ['kontrol level pakai sensor analog 4-20mA, pompa nyala di bawah 30% mati di atas 80%', 'level tangki analog dengan setpoint dan alarm'],
      en: ['Analog 4–20 mA level control: pump on below 30 %, off above 80 %'],
      checks: () => [{ do: { AUTO: true, LEVEL_RAW: 1000 }, wait: 50, expect: { PUMP: true } }, { do: { LEVEL_RAW: 2400 }, wait: 50, expect: { PUMP: true } }, { do: { LEVEL_RAW: 3300 }, wait: 50, expect: { PUMP: false } }, { do: { LEVEL_RAW: 2400 }, wait: 50, expect: { PUMP: false } }],
    },
  ]),
  ...T('temperature', ['suhu', 'temperature', 'heater', 'pemanas', 'setpoint', 'histeresis', 'analog', 'oven'], [
    {
      params: { sp: 60, hyst: 2, range: 200 },
      id: ['kontrol suhu heater on off setpoint 60 derajat histeresis 2', 'oven dengan sensor suhu analog dan alarm overheat'],
      en: ['On/off heater control at 60 °C with 2 °C hysteresis'],
      checks: () => [{ do: { RUN: true, TEMP_RAW: 1000 }, wait: 50, expect: { HEATER: true } }, { do: { TEMP_RAW: 1260 }, wait: 50, expect: { HEATER: false } }, { do: { TEMP_RAW: 1200 }, wait: 50, expect: { HEATER: false } }, { do: { TEMP_RAW: 1100 }, wait: 50, expect: { HEATER: true } }],
    },
  ]),
  ...T('pick-place', ['pick and place', 'pneumatik', 'silinder', 'gripper', 'limit switch', 'sequence', 'langkah'], [
    {
      params: { grip: 1 },
      id: ['pick and place pneumatik: turun, jepit, naik, geser, turun, lepas, naik, kembali', 'robot pneumatik 2 sumbu dengan limit switch'],
      en: ['Pneumatic pick & place: down, grip, up, slide, down, release, up, back'],
      checks: (p) => {
        const y = (d: boolean, g: boolean, r: boolean) => ({ Y_DOWN: d, Y_GRIP: g, Y_RIGHT: r });
        const gr = s(p, 'grip');
        return [{ do: { LS_UP: true, LS_LEFT: true }, wait: 20, expect: y(false, false, false) },
          { do: { LS_LEFT: false }, wait: 20 }, ...press('START'), { wait: 20, expect: y(false, false, false), why: 'no start away from home' }, { do: { LS_LEFT: true }, wait: 20 },
          ...press('START'), { wait: 50, expect: y(true, false, false), why: '1 down' },
          { do: { LS_UP: false, LS_DOWN: true }, wait: 50, expect: y(true, true, false), why: '2 grip, stays down' }, { wait: gr - 400, expect: y(true, true, false) },
          { wait: 600, expect: y(false, true, false), why: '3 up after the grip time' }, { do: { LS_DOWN: false, LS_UP: true }, wait: 50, expect: y(false, true, true), why: '4 slide right' },
          { do: { LS_LEFT: false, LS_RIGHT: true }, wait: 50, expect: y(true, true, true), why: '5 down to place' }, { do: { LS_UP: false, LS_DOWN: true }, wait: 50, expect: y(true, false, true), why: '6 release' },
          { wait: gr - 400, expect: y(true, false, true) }, { wait: 600, expect: y(false, false, true), why: '7 up' }, { do: { LS_DOWN: false, LS_UP: true }, wait: 50, expect: y(false, false, false), why: '8 back left' },
          { do: { LS_RIGHT: false, LS_LEFT: true }, wait: 50, expect: y(false, false, false) }, ...press('START'), { wait: 50, expect: y(true, false, false), why: 'next cycle' }, ...press('STOP'), { wait: 50, expect: y(false, false, false), why: 'STOP aborts' }];
      },
    },
  ]),
  ...T('elevator', ['lift', 'elevator', 'lantai', 'floor', 'panggil', 'call', 'motor naik turun'], [
    {
      params: {},
      id: ['lift 3 lantai dengan tombol panggil dan sensor lantai', 'elevator sederhana tiga lantai'],
      en: ['Three-floor elevator with call buttons and floor sensors'],
      checks: () => {
        const m = (u: boolean, d: boolean) => ({ MOTOR_UP: u, MOTOR_DOWN: d });
        return [{ do: { LS1: true }, wait: 50, expect: m(false, false) }, ...press('CALL1'), { wait: 20, expect: { ...m(false, false), H_CALL1: false }, why: 'already at floor 1' },
          ...press('CALL3'), { wait: 20, expect: { ...m(true, false), H_CALL3: true } }, { do: { LS1: false }, wait: 50, expect: m(true, false) }, ...press('CALL2'), { wait: 20, expect: { H_CALL2: true } },
          { do: { LS2: true }, wait: 50, expect: { ...m(true, false), H_CALL2: false, H_CALL3: true }, why: 'serves floor 2 on the way, keeps going up' }, { do: { LS2: false }, wait: 50 },
          { do: { LS3: true }, wait: 50, expect: { ...m(false, false), H_CALL3: false } }, ...press('CALL1'), { wait: 20, expect: { ...m(false, true), H_CALL1: true } },
          { do: { LS3: false }, wait: 50 }, { do: { LS2: true }, wait: 50, expect: m(false, true) }, { do: { LS2: false }, wait: 50 }, { do: { LS1: true }, wait: 50, expect: { ...m(false, false), H_CALL1: false } },
          ...press('CALL2'), { wait: 20, expect: m(true, false) }, { do: { ESTOP: true }, wait: 50, expect: m(false, false), why: 'emergency stop' }, { do: { ESTOP: false }, wait: 50, expect: m(true, false) },
          { do: { LS1: false }, wait: 50 }, { do: { LS2: true }, wait: 50, expect: { ...m(false, false), H_CALL2: false } }];
      },
    },
  ]),
];
