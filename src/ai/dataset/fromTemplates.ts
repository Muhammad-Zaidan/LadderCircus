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
      checks: (p) => [...press('START'), { wait: 100, expect: { KM_MAIN: true, KM_STAR: true, KM_DELTA: false } },
        { wait: s(p, 'starTime') + 300, expect: { KM_STAR: false, KM_DELTA: true }, why: 'delta after the star time' }, ...press('STOP'), { wait: 50, expect: { KM_MAIN: false, KM_DELTA: false } }],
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
      checks: () => [...press('FWD'), { wait: 100, expect: { KM_FWD: true, KM_REV: false } }, ...press('REV'), { wait: 100, expect: { KM_FWD: false }, why: 'REV cuts FWD first' },
        ...press('STOP'), ...press('REV'), { wait: 100, expect: { KM_REV: true, KM_FWD: false } }],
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
      checks: () => [...press('START'), { wait: 9000, expect: { KM5: true } }],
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
      checks: (p) => [...press('START'), ...Array.from({ length: Number(p.batch) }, () => press('SENSOR')).flat(), { wait: 50, expect: { MOTOR: false, H_FULL: true } }, ...press('RESET'), { wait: 50, expect: { H_FULL: false } }],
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
        { wait: s(p, 'fill') + 100, expect: { V_FILL: false, CONVEYOR: true } }],
    },
  ]),
  ...T('traffic', ['traffic', 'lampu lalu lintas', 'perempatan', 'merah', 'kuning', 'hijau', 'timer'], [
    {
      params: { green: 10, yellow: 3 },
      id: ['lampu lalu lintas perempatan 2 arah, hijau 10 detik kuning 3 detik', 'traffic light simpang empat'],
      en: ['Two-way intersection traffic light, 10 s green, 3 s yellow'],
      checks: (p) => [{ do: { RUN: true }, wait: 200, expect: { A_GREEN: true, B_RED: true, A_RED: false } }, { wait: s(p, 'green'), expect: { A_YELLOW: true } }, { wait: s(p, 'yellow'), expect: { A_RED: true, B_GREEN: true } }],
    },
  ]),
  ...T('parking', ['parkir', 'parking', 'counter', 'kapasitas', 'penuh', 'compare', 'mobil'], [
    {
      params: { cap: 20 },
      id: ['penghitung mobil parkir kapasitas 20, lampu PENUH, palang tidak buka saat penuh', 'counter parkiran masuk keluar'],
      en: ['Car park counter, capacity 20, FULL sign and gate lock'],
      checks: () => [...Array.from({ length: 20 }, () => press('SENS_IN')).flat(), { wait: 50, expect: { H_FULL: true, GATE_OPEN: false, COUNT: 20 } }, ...press('SENS_OUT'), { wait: 50, expect: { H_FULL: false, COUNT: 19 } }],
    },
  ]),
  ...T('stair-light', ['lampu tangga', 'stair', 'toggle', 'dua tombol', 'otomatis mati', 'timer'], [
    {
      params: { auto: 60 },
      id: ['lampu tangga dengan dua tombol, tekan sekali nyala tekan lagi mati, mati sendiri 60 detik', 'saklar tukar pakai PLC'],
      en: ['Stair light with two buttons: press to toggle, auto off after 60 s'],
      checks: (p) => [...press('PB_DOWN'), { wait: 50, expect: { LAMP: true } }, ...press('PB_UP'), { wait: 50, expect: { LAMP: false } }, ...press('PB_UP'), { wait: s(p, 'auto') + 200, expect: { LAMP: false }, why: 'auto off' }],
    },
  ]),
  ...T('alarm', ['alarm', 'acknowledge', 'buzzer', 'kedip', 'blink', 'reset', 'gangguan'], [
    {
      params: { blink: 500 },
      id: ['alarm dengan buzzer dan lampu kedip, tombol ACK mematikan buzzer, RESET setelah normal', 'annunciator sederhana'],
      en: ['Alarm with buzzer and flashing lamp, ACK silences, RESET once cleared'],
      checks: () => [{ do: { FAULT: true }, wait: 100, expect: { BUZZER: true } }, ...press('ACK'), { wait: 50, expect: { BUZZER: false, H_ALARM: true } }, ...press('RESET'), { wait: 50, expect: { H_ALARM: true }, why: 'no reset while the fault is present' }, { do: { FAULT: false }, wait: 50 }, ...press('RESET'), { wait: 50, expect: { H_ALARM: false } }],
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
      checks: () => [{ do: { LS_UP: true, LS_LEFT: true }, wait: 20 }, ...press('START'), { wait: 50, expect: { Y_DOWN: true } }, { do: { LS_UP: false, LS_DOWN: true }, wait: 50, expect: { Y_GRIP: true, Y_DOWN: true }, why: 'stays down while gripping' }],
    },
  ]),
  ...T('elevator', ['lift', 'elevator', 'lantai', 'floor', 'panggil', 'call', 'motor naik turun'], [
    {
      params: {},
      id: ['lift 3 lantai dengan tombol panggil dan sensor lantai', 'elevator sederhana tiga lantai'],
      en: ['Three-floor elevator with call buttons and floor sensors'],
      checks: () => [{ do: { LS1: true }, wait: 50 }, ...press('CALL3'), { do: { LS1: false }, wait: 50, expect: { MOTOR_UP: true } }, { do: { LS3: true }, wait: 50, expect: { MOTOR_UP: false, H_CALL3: false } }],
    },
  ]),
];
