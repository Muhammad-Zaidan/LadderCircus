/**
 * Commissioning specs per plant model: the signals a program must wire up, what must never happen
 * (invariants), the operator script of the acceptance test, and how the run is judged.
 */
import { PLANTS } from '../viz/plants';
import type { Check, Invariant, Kpi, PlantSpec, RunSummary, Signal, Txt } from './types';

const T = (id: string, en: string): Txt => ({ id, en });
const pct = (x: number) => `${Math.round(x * 100)} %`;
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const ck = (ok: boolean, id: string, en: string, detail?: string): Check => ({ ok, say: T(id, en), detail });
const kpi = (id: string, en: string, value: string | number): Kpi => ({ say: T(id, en), value: String(value) });
const duty = (r: RunSummary, s: string) => pct((r.onMs[s] ?? 0) / r.durMs);

/* ---------- shared signal/invariant pieces ---------- */
const LOW = /^(LS|LSL|FS|FLS|FLOAT|LVL|LEVEL|SW|LV)?_?(LOW|LO|L|RENDAH|BAWAH|MIN|EMPTY|KOSONG)$|^LSL\d*$/;
const HIGH = /^(LS|LSH|FS|FLS|FLOAT|LVL|LEVEL|SW|LV)?_?(HIGH|HI|H|TINGGI|ATAS|MAX|FULL|PENUH)$|^LSH\d*$/;
const PUMP = /^(KM|M|Y|Q|MTR|MOTOR)?_?(PUMP|POMPA)(_?\d|_?FILL|_?IN|_?ISI)?$/;
const DRAIN = /^(KM|M|Y|Q|MTR|MOTOR)?_?(DRAIN|KURAS|SUMP|BUANG)(_?PUMP|_?POMPA)?(_?\d)?$|^(KM|M|Y|Q)?_?(PUMP|POMPA)_?(DRAIN|KURAS|OUT|BUANG)$/;
const AUTO = /^(AUTO|RUN|ON|START|ENABLE|SS_?AUTO|SEL_?AUTO|S_?AUTO|PB_?START|SW_?ON)$/;
const START = /^(START|PB_?START|RUN|ON|PB_?ON|S_?START|BTN_?START|MULAI)$/;

const sensor = (name: string, say: Txt, alias?: RegExp, hint?: RegExp, extra: Partial<Signal> = {}): Signal => ({ name, role: 'sensor', kind: 'bit', say, alias, hint, ...extra });
const actuator = (name: string, say: Txt, alias?: RegExp, hint?: RegExp, extra: Partial<Signal> = {}): Signal => ({ name, role: 'actuator', say, alias, hint, ...extra });
const operator = (name: string, say: Txt, alias?: RegExp, hint?: RegExp, extra: Partial<Signal> = {}): Signal => ({ name, role: 'operator', say, alias, hint, ...extra });

const overflow = (limit = 0.97): Invariant => ({
  id: 'overflow', severity: 'safety',
  say: T('Tangki meluap', 'Tank overflows'),
  fix: T('Pompa/katup isi harus mati di level tinggi. Tambahkan sakelar overflow terpisah yang memutus pengisian, supaya satu sensor rusak tidak membuat tangki meluap.',
    'The fill pump/valve must stop at the high level. Add a separate overflow switch that cuts the fill, so one failed sensor cannot overflow the tank.'),
  holdMs: 100,
  bad: (ps) => ps.level >= limit,
});

const tankSignals = (levelSensors: Signal[]): Signal[] => [
  ...levelSensors,
  actuator('PUMP', T('Pompa pengisi', 'Fill pump'), PUMP, /^(?!.*(drain|kuras|buang|sump)).*(pompa|pump)/i),
  operator('AUTO', T('Selector AUTO / tombol jalan', 'AUTO selector / run button'), AUTO, /auto|jalan|run/i, { optional: true }),
];

const tankChecks = (r: RunSummary): Check[] => [
  ck((r.starts.PUMP ?? 0) >= 2, 'Pompa hidup-mati sendiri mengikuti level', 'The pump cycles by itself with the level', `${r.starts.PUMP ?? 0}×`),
  ck((r.min.level ?? 0) >= 0.15 && (r.max.level ?? 1) <= 0.93, 'Level dijaga di antara batas bawah dan atas', 'The level is held between the low and high limits', `${pct(r.min.level ?? 0)} – ${pct(r.max.level ?? 0)}`),
  ck((r.starts.PUMP ?? 0) <= (r.durMs / 60000) * 8, 'Pompa tidak sering start-stop (histeresis bekerja)', 'The pump does not chatter (hysteresis works)', `${(((r.starts.PUMP ?? 0) / r.durMs) * 60000).toFixed(1)} /min`),
];
const tankKpis = (r: RunSummary): Kpi[] => [
  kpi('Start pompa', 'Pump starts', r.starts.PUMP ?? 0),
  kpi('Duty pompa', 'Pump duty', duty(r, 'PUMP')),
  kpi('Rentang level', 'Level range', `${pct(r.min.level ?? 0)} – ${pct(r.max.level ?? 0)}`),
];
const tankInv: Invariant[] = [
  overflow(),
  {
    id: 'dry', severity: 'process',
    say: T('Tangki kosong (pemakai kehabisan)', 'Tank runs empty (consumers starve)'),
    fix: T('Pompa harus hidup begitu level turun di bawah batas bawah.', 'The pump must start as soon as the level drops below the low limit.'),
    holdMs: 500,
    bad: (ps) => ps.level <= 0.03 && ps.t > 5,
  },
];

/* ---------- specs ---------- */
export const SPECS: PlantSpec[] = [
  {
    id: 'tank-level',
    title: T('Tangki dengan 2 sakelar level', 'Tank with 2 level switches'),
    summary: T('Pompa mengisi, pemakaian menguras. Sakelar level rendah dan tinggi.', 'A pump fills, consumption drains. Low and high level switches.'),
    plant: PLANTS['tank-level'],
    signals: tankSignals([
      sensor('LS_LOW', T('Sakelar level rendah: ON bila level di atas batas bawah (25 %)', 'Low level switch: ON when the level is above the low mark (25 %)'), LOW, /rendah|low/i),
      sensor('LS_HIGH', T('Sakelar level tinggi: ON bila level di atas batas atas (85 %)', 'High level switch: ON when the level is above the high mark (85 %)'), HIGH, /tinggi|high|penuh|full/i),
      sensor('LS_OVERFLOW', T('Sakelar overflow (cadangan): ON di atas 95 %', 'Overflow switch (backup): ON above 95 %'), /OVERFLOW|LUAP|^(LS|LSHH|FS)_?(HH|HIHI|OVF|OF)$|^LSHH$/, /overflow|luap/i, { optional: true }),
      sensor('LS_SUMP', T('Sumber air tersedia (bak hisap): selalu ON', 'Supply available (suction sump): always ON'), /SUMP|^(LS|FS)_?(SUCTION|HISAP|SOURCE|SUPPLY|DRY)$/, /hisap|sump|suction|sumber|dry/i, { optional: true }),
    ]),
    invariants: tankInv,
    script: [{ at: 500, sig: 'AUTO', act: 'engage', say: T('Operator memilih AUTO', 'Operator selects AUTO') }],
    durMs: 90_000,
    checks: tankChecks,
    kpis: tankKpis,
  },
  {
    id: 'analog-level',
    title: T('Tangki dengan sensor level analog', 'Tank with an analog level sensor'),
    summary: T('Pompa mengisi, pemakaian menguras. Transmitter level 0–100 % ke input analog.', 'A pump fills, consumption drains. A 0–100 % level transmitter on an analog input.'),
    plant: PLANTS['analog-level'],
    signals: tankSignals([
      sensor('LEVEL_RAW', T('Transmitter level: skala penuh = tangki penuh', 'Level transmitter: full scale = tank full'), /^(LEVEL|LVL|LT|LI|LIT)\d*(_?RAW|_?AI|_?IN)?$|^AI_?(LEVEL|LVL)$/, /level|ketinggian/i, { kind: 'word', full: 4000, range: 100, unit: '%' }),
    ]),
    invariants: tankInv,
    script: [{ at: 500, sig: 'AUTO', act: 'engage', say: T('Operator memilih AUTO', 'Operator selects AUTO') }],
    durMs: 90_000,
    checks: tankChecks,
    kpis: tankKpis,
  },
  {
    id: 'sump',
    title: T('Bak penampung dengan pompa kuras', 'Sump with a drain pump'),
    summary: T('Air masuk terus-menerus, pompa kuras membuangnya. Sakelar level rendah, tinggi dan proteksi kering.', 'Water keeps flowing in, a drain pump empties it. Low, high and dry-run level switches.'),
    plant: PLANTS.sump,
    signals: [
      sensor('LS_LOW', T('Level rendah: ON bila level di atas 25 %', 'Low level: ON when the level is above 25 %'), LOW, /rendah|low/i),
      sensor('LS_HIGH', T('Level tinggi: ON bila level di atas 85 %', 'High level: ON when the level is above 85 %'), HIGH, /tinggi|high|penuh|full/i),
      sensor('LS_OVERFLOW', T('Sakelar overflow: ON di atas 95 %', 'Overflow switch: ON above 95 %'), /OVERFLOW|LUAP|^(LS|LSHH|FS)_?(HH|HIHI|OVF|OF)$|^LSHH$/, /overflow|luap/i, { optional: true }),
      sensor('LS_SUMP', T('Proteksi kering: ON selama masih ada air di hisapan (> 5 %)', 'Dry-run protection: ON while there is water at the suction (> 5 %)'), /SUMP|^(LS|FS)_?(SUCTION|HISAP|DRY|LL|LOLO)$|^LSLL$/, /hisap|sump|suction|kering|dry/i, { optional: true }),
      actuator('DRAIN_PUMP', T('Pompa kuras', 'Drain pump'), DRAIN, /drain|kuras|buang|sump/i),
      operator('AUTO', T('Selector AUTO', 'AUTO selector'), AUTO, /auto|jalan|run/i, { optional: true }),
    ],
    invariants: [
      overflow(),
      {
        id: 'dry-run', severity: 'process',
        say: T('Pompa jalan kering (bak sudah kosong)', 'Pump runs dry (the sump is empty)'),
        fix: T('Matikan pompa kuras di level rendah, dan pakai sakelar proteksi kering sebagai cadangan.', 'Stop the drain pump at the low level, with a dry-run switch as a backup.'),
        holdMs: 500,
        bad: (ps, cmd) => cmd('DRAIN_PUMP') && ps.level <= 0.02,
      },
    ],
    script: [{ at: 500, sig: 'AUTO', act: 'engage', say: T('Operator memilih AUTO', 'Operator selects AUTO') }],
    durMs: 90_000,
    checks: (r) => [
      ck((r.starts.DRAIN_PUMP ?? 0) >= 2, 'Pompa kuras hidup-mati sendiri mengikuti level', 'The drain pump cycles by itself with the level', `${r.starts.DRAIN_PUMP ?? 0}×`),
      ck((r.min.level ?? 0) >= 0.15 && (r.max.level ?? 1) <= 0.93, 'Level dijaga di antara batas bawah dan atas', 'The level is held between the low and high limits', `${pct(r.min.level ?? 0)} – ${pct(r.max.level ?? 0)}`),
      ck((r.starts.DRAIN_PUMP ?? 0) <= (r.durMs / 60000) * 8, 'Pompa tidak sering start-stop', 'The pump does not chatter', `${(((r.starts.DRAIN_PUMP ?? 0) / r.durMs) * 60000).toFixed(1)} /min`),
    ],
    kpis: (r) => [
      kpi('Start pompa', 'Pump starts', r.starts.DRAIN_PUMP ?? 0),
      kpi('Duty pompa', 'Pump duty', duty(r, 'DRAIN_PUMP')),
      kpi('Rentang level', 'Level range', `${pct(r.min.level ?? 0)} – ${pct(r.max.level ?? 0)}`),
    ],
  },
  {
    id: 'temperature',
    title: T('Oven dengan heater dan sensor suhu', 'Oven with heater and temperature sensor'),
    summary: T('Heater memanaskan, panas hilang ke sekitar. Sensor suhu analog, skala penuh 200 °C.', 'A heater warms it up, heat leaks to the room. Analog temperature sensor, 200 °C full scale.'),
    plant: PLANTS.temperature,
    signals: [
      sensor('TEMP_RAW', T('Sensor suhu: skala penuh = 200 °C', 'Temperature sensor: full scale = 200 °C'), /^(TEMP|SUHU|TT|TI|TIC|PT100|TC|T)\d*(_?RAW|_?AI|_?IN)?$|^AI_?(TEMP|SUHU)$/, /suhu|temp/i, { kind: 'word', full: 4000, range: 200, unit: '°C' }),
      actuator('HEATER', T('Heater / elemen pemanas', 'Heater element'), /^(KM|Y|Q|SSR)?_?(HEATER|HEAT|HTR|PEMANAS|ELEMENT|H\d)$/, /heater|pemanas|panas/i),
      operator('RUN', T('Sakelar jalan', 'Run switch'), AUTO, /jalan|run|auto/i, { optional: true }),
    ],
    invariants: [{
      id: 'overheat', severity: 'safety',
      say: T('Suhu lebih dari 120 °C', 'Temperature above 120 °C'),
      fix: T('Heater harus mati di atas setpoint. Untuk keamanan, pakai thermostat pembatas terpisah yang memutus heater, karena sensor yang putus terbaca 0 °C dan membuat heater terus menyala.',
        'The heater must switch off above the setpoint. For safety, use a separate limit thermostat that cuts the heater: a broken sensor reads 0 °C and keeps the heater on.'),
      holdMs: 200,
      bad: (ps) => ps.temp > 120,
    }],
    script: [{ at: 500, sig: 'RUN', act: 'engage', say: T('Operator menyalakan RUN', 'Operator turns RUN on') }],
    durMs: 150_000,
    checks: (r) => [
      ck((r.starts.HEATER ?? 0) >= 3, 'Heater on/off mengatur suhu', 'The heater cycles to regulate', `${r.starts.HEATER ?? 0}×`),
      ck((r.max.temp ?? 0) - (r.min.temp ?? 0) <= 25, 'Suhu stabil di sekitar setpoint (ayunan ≤ 25 °C)', 'Temperature is steady around the setpoint (swing ≤ 25 °C)', `${(r.min.temp ?? 0).toFixed(0)} – ${(r.max.temp ?? 0).toFixed(0)} °C`),
    ],
    kpis: (r) => [
      kpi('Rentang suhu', 'Temperature range', `${(r.min.temp ?? 0).toFixed(1)} – ${(r.max.temp ?? 0).toFixed(1)} °C`),
      kpi('Duty heater', 'Heater duty', duty(r, 'HEATER')),
      kpi('Start heater', 'Heater starts', r.starts.HEATER ?? 0),
    ],
  },
  {
    id: 'mixing',
    title: T('Tangki mixing (isi → aduk → kuras)', 'Mixing tank (fill → mix → drain)'),
    summary: T('Katup masuk, pengaduk, katup keluar, sakelar level tinggi dan rendah.', 'Inlet valve, mixer, outlet valve, high and low level switches.'),
    plant: PLANTS.mixing,
    signals: [
      sensor('LS_HIGH', T('Level tinggi: ON di atas 90 %', 'High level: ON above 90 %'), HIGH, /tinggi|high|penuh|full/i),
      sensor('LS_LOW', T('Level rendah: ON selama tangki belum kosong (> 5 %)', 'Low level: ON while the tank is not empty (> 5 %)'), LOW, /rendah|low|kosong|empty/i),
      actuator('V_IN', T('Katup masuk', 'Inlet valve'), /^(V|SV|Y|XV|KV|VALVE)?_?(IN|INLET|ISI|FILL|MASUK)\d*$|^(INLET|FILL)_?(V|VALVE|SV)$/, /masuk|inlet|isi|fill/i),
      actuator('MIXER', T('Motor pengaduk', 'Mixer motor'), /MIX|AGIT|ADUK|STIR/, /aduk|mix|agit/i),
      actuator('V_OUT', T('Katup keluar / kuras', 'Outlet / drain valve'), /^(V|SV|Y|XV|KV|VALVE)?_?(OUT|OUTLET|DRAIN|KURAS|BUANG|KELUAR)\d*$|^(OUTLET|DRAIN)_?(V|VALVE|SV)$/, /keluar|kuras|drain|outlet|buang/i),
      operator('START', T('Tombol START', 'START button'), START, /start|mulai/i),
    ],
    invariants: [
      overflow(0.98),
      {
        id: 'mixer-dry', severity: 'process',
        say: T('Pengaduk berputar di tangki kosong', 'Mixer runs in an empty tank'),
        fix: T('Kunci pengaduk dengan level rendah (LS_LOW) atau jalankan hanya di langkah aduk.', 'Interlock the mixer with the low level (LS_LOW) or run it only in the mix step.'),
        holdMs: 800,
        bad: (ps, cmd) => cmd('MIXER') && ps.level < 0.03,
      },
      {
        id: 'in-out', severity: 'process',
        say: T('Katup masuk dan keluar terbuka bersamaan', 'Inlet and outlet open at the same time'),
        fix: T('Beri interlock: katup keluar hanya di langkah kuras, katup masuk hanya di langkah isi.', 'Interlock them: outlet only in the drain step, inlet only in the fill step.'),
        holdMs: 300,
        bad: (_ps, cmd) => cmd('V_IN') && cmd('V_OUT'),
      },
    ],
    script: [
      { at: 500, sig: 'START', act: 'press', say: T('START batch 1', 'START batch 1') },
      { at: 40_000, sig: 'START', act: 'press', say: T('START batch 2', 'START batch 2') },
    ],
    durMs: 80_000,
    checks: (r) => [
      ck((r.ps.batches ?? 0) >= 2, 'Dua batch selesai (isi, aduk, kuras)', 'Two batches complete (fill, mix, drain)', `${r.ps.batches ?? 0}`),
      ck((r.onMs.MIXER ?? 0) > 0, 'Pengaduk bekerja', 'The mixer runs', sec(r.onMs.MIXER ?? 0)),
    ],
    kpis: (r) => [
      kpi('Batch selesai', 'Batches done', r.ps.batches ?? 0),
      kpi('Waktu aduk total', 'Total mixing time', sec(r.onMs.MIXER ?? 0)),
      kpi('Level tertinggi', 'Highest level', pct(r.max.level ?? 0)),
    ],
  },
  {
    id: 'conveyor-count',
    title: T('Conveyor dengan sensor produk', 'Conveyor with a product sensor'),
    summary: T('Produk lewat dengan jarak tetap; sensor ON saat produk di depannya.', 'Products pass at a fixed pitch; the sensor is ON while one is in front of it.'),
    plant: PLANTS['conveyor-count'],
    signals: [
      sensor('SENSOR', T('Sensor produk (photo-eye / proximity)', 'Product sensor (photo-eye / proximity)'), /^(SENSOR|SEN|PE|PH|PHOTO|PROX|BEAM|EYE|PS|S|B|SNS)_?\d*$|^(SENSOR|PE|PROX)_?(PRODUK|PRODUCT|ITEM|BOX|COUNT)$/, /sensor|produk|product|barang|item|box/i),
      actuator('MOTOR', T('Motor conveyor', 'Conveyor motor'), /^(MOTOR|KM|CONV|CONVEYOR|M|MTR|Q)_?\d*$|^(KM|M|MOTOR)_?(CONV|CONVEYOR|BELT)$/, /conveyor|motor|belt|ban/i),
      operator('START', T('Tombol START', 'START button'), START, /start|mulai/i),
      operator('RESET', T('Tombol RESET hitungan', 'Count RESET button'), /^(RESET|RST|PB_?RESET|PB_?RST|CLR|CLEAR)$/, /reset/i, { optional: true }),
    ],
    invariants: [],
    script: [
      { at: 500, sig: 'START', act: 'press', say: T('START', 'START') },
      { at: 45_000, sig: 'RESET', act: 'press', say: T('RESET hitungan', 'RESET the count') },
      { at: 46_000, sig: 'START', act: 'press', say: T('START batch berikutnya', 'START the next batch') },
    ],
    durMs: 90_000,
    checks: (r) => [
      ck(Math.floor((r.ps.pos ?? 0) / 0.25) >= 3, 'Conveyor jalan dan produk lewat sensor', 'The conveyor runs and products pass the sensor', `${Math.floor((r.ps.pos ?? 0) / 0.25)}`),
      ck((r.onMs.MOTOR ?? 0) < r.durMs * 0.9, 'Conveyor berhenti sendiri setelah batch', 'The conveyor stops by itself after the batch', duty(r, 'MOTOR')),
    ],
    kpis: (r) => [
      kpi('Produk lewat', 'Products passed', Math.floor((r.ps.pos ?? 0) / 0.25)),
      kpi('Duty conveyor', 'Conveyor duty', duty(r, 'MOTOR')),
      kpi('Start motor', 'Motor starts', r.starts.MOTOR ?? 0),
    ],
  },
  {
    id: 'filling',
    title: T('Mesin pengisi botol', 'Bottle filling machine'),
    summary: T('Conveyor membawa botol ke nozzle; isi penuh butuh ±2 detik.', 'A conveyor carries bottles to the nozzle; a full fill takes about 2 seconds.'),
    plant: PLANTS.filling,
    signals: [
      sensor('BOTTLE', T('Sensor botol di bawah nozzle', 'Bottle-under-nozzle sensor'), /^(BOTTLE|BOTOL|PE|PH|PHOTO|PROX|SENSOR|SEN|S|B)_?\d*$|BOTTLE|BOTOL/, /botol|bottle|sensor/i),
      actuator('CONVEYOR', T('Motor conveyor', 'Conveyor motor'), /^(CONV|CONVEYOR|MOTOR|KM|M|MTR|Q)_?\d*$|CONV/, /conveyor|motor|belt/i),
      actuator('V_FILL', T('Katup isi / nozzle', 'Fill valve / nozzle'), /FILL|ISI|NOZZLE|^(V|SV|Y|XV|VALVE)_?\d*$/, /isi|fill|nozzle|katup|valve/i),
      operator('START', T('Tombol START', 'START button'), START, /start|mulai/i),
    ],
    invariants: [
      {
        id: 'spill', severity: 'process',
        say: T('Katup isi terbuka tanpa botol (tumpah)', 'Fill valve open with no bottle (spill)'),
        fix: T('Katup isi hanya boleh terbuka saat sensor botol ON dan conveyor berhenti.', 'Open the fill valve only while the bottle sensor is ON and the conveyor is stopped.'),
        holdMs: 150,
        bad: (ps, cmd, prev) => cmd('V_FILL') && ps.spill > (prev?.spill ?? 0),
      },
      {
        id: 'move-fill', severity: 'process',
        say: T('Conveyor jalan saat mengisi', 'Conveyor moves while filling'),
        fix: T('Hentikan conveyor selama katup isi terbuka (interlock).', 'Stop the conveyor while the fill valve is open (interlock).'),
        holdMs: 150,
        bad: (_ps, cmd) => cmd('CONVEYOR') && cmd('V_FILL'),
      },
    ],
    script: [{ at: 500, sig: 'START', act: 'press', say: T('START produksi', 'START production') }],
    durMs: 60_000,
    checks: (r) => [
      ck((r.ps.filled ?? 0) >= 5, 'Botol terisi berurutan', 'Bottles are filled one after another', `${r.ps.filled ?? 0}`),
      ck((r.ps.short ?? 0) === 0, 'Tidak ada botol yang kurang isi', 'No under-filled bottles', `${r.ps.short ?? 0}`),
    ],
    kpis: (r) => [
      kpi('Botol terisi', 'Bottles filled', r.ps.filled ?? 0),
      kpi('Throughput', 'Throughput', `${(((r.ps.filled ?? 0) / r.durMs) * 60000).toFixed(1)} /min`),
      kpi('Kurang isi', 'Under-filled', r.ps.short ?? 0),
      kpi('Waktu tumpah', 'Spill time', sec((r.ps.spill ?? 0) * 1000)),
    ],
  },
  {
    id: 'pick-place',
    title: T('Pick & place pneumatik 2 sumbu', '2-axis pneumatic pick & place'),
    summary: T('Silinder turun, gripper, silinder geser, dengan limit switch di setiap ujung.', 'Lift cylinder, gripper and slide cylinder with a limit switch at every end.'),
    plant: PLANTS['pick-place'],
    signals: [
      sensor('LS_UP', T('Limit atas', 'Up limit'), /^(LS|SQ|S|B|LIM)_?(UP|ATAS|NAIK|TOP|U)$/, /atas|up\b|naik/i),
      sensor('LS_DOWN', T('Limit bawah', 'Down limit'), /^(LS|SQ|S|B|LIM)_?(DOWN|DN|BAWAH|TURUN|BOTTOM|D)$/, /bawah|down|turun/i),
      sensor('LS_LEFT', T('Limit kiri (posisi ambil)', 'Left limit (pick position)'), /^(LS|SQ|S|B|LIM)_?(LEFT|KIRI|HOME|L|BACK|RET)$/, /kiri|left|home|ambil/i),
      sensor('LS_RIGHT', T('Limit kanan (posisi taruh)', 'Right limit (place position)'), /^(LS|SQ|S|B|LIM)_?(RIGHT|KANAN|R|FWD|EXT)$/, /kanan|right|taruh/i),
      actuator('Y_DOWN', T('Solenoid turun', 'Down solenoid'), /^(Y|SOL|SV|V|CYL)?_?(DOWN|TURUN|LOWER|DN)$/, /turun|down|lower/i),
      actuator('Y_GRIP', T('Solenoid gripper', 'Gripper solenoid'), /GRIP|JEPIT|CLAMP|VAC|CEKAM/, /grip|jepit|clamp|vakum|vacuum/i),
      actuator('Y_RIGHT', T('Solenoid geser kanan', 'Slide-right solenoid'), /^(Y|SOL|SV|V|CYL)?_?(RIGHT|KANAN|SLIDE|GESER|FWD|EXT)$/, /kanan|right|geser|slide/i),
      operator('START', T('Tombol START siklus', 'Cycle START button'), START, /start|mulai/i),
    ],
    invariants: [
      {
        id: 'collision', severity: 'safety',
        say: T('Lengan bergeser saat belum di atas (tabrakan)', 'Arm slides while not up (collision)'),
        fix: T('Silinder geser hanya boleh bergerak setelah limit atas ON.', 'Only move the slide cylinder after the up limit is ON.'),
        bad: (ps, _c, prev) => !!prev && Math.abs(ps.x - prev.x) > 1e-9 && ps.z > 0.15,
      },
      {
        id: 'drop', severity: 'safety',
        say: T('Benda dilepas di luar posisi taruh (jatuh)', 'Part released outside the place position (falls)'),
        fix: T('Buka gripper hanya di langkah lepas: posisi kanan dan bawah.', 'Open the gripper only in the release step: right and down.'),
        bad: (ps) => ps.partAt === 2,
      },
    ],
    script: [
      { at: 500, sig: 'START', act: 'press', say: T('START siklus 1', 'START cycle 1') },
      { at: 15_000, sig: 'START', act: 'press', say: T('START siklus 2', 'START cycle 2') },
    ],
    durMs: 30_000,
    checks: (r) => [
      ck((r.ps.moved ?? 0) >= 2, 'Dua benda dipindahkan', 'Two parts moved', `${r.ps.moved ?? 0}`),
      ck((r.ps.z ?? 1) < 0.05 && (r.ps.x ?? 1) < 0.05, 'Lengan kembali ke posisi awal', 'The arm returns home', `x=${(r.ps.x ?? 0).toFixed(2)} z=${(r.ps.z ?? 0).toFixed(2)}`),
    ],
    kpis: (r) => [
      kpi('Benda dipindah', 'Parts moved', r.ps.moved ?? 0),
      kpi('Langkah turun', 'Down strokes', r.starts.Y_DOWN ?? 0),
      kpi('Waktu turun total', 'Time down', sec(r.onMs.Y_DOWN ?? 0)),
    ],
  },
  {
    id: 'elevator',
    title: T('Lift 3 lantai', '3-floor elevator'),
    summary: T('Kabin naik/turun, sensor posisi di tiap lantai.', 'The car moves up/down, a position sensor at every floor.'),
    plant: PLANTS.elevator,
    signals: [
      sensor('LS1', T('Sensor lantai 1', 'Floor 1 sensor'), /^(LS|SQ|POS|FLOOR|FL|S|PX)_?(L|LT)?1$/, /lantai 1|floor 1/i),
      sensor('LS2', T('Sensor lantai 2', 'Floor 2 sensor'), /^(LS|SQ|POS|FLOOR|FL|S|PX)_?(L|LT)?2$/, /lantai 2|floor 2/i),
      sensor('LS3', T('Sensor lantai 3', 'Floor 3 sensor'), /^(LS|SQ|POS|FLOOR|FL|S|PX)_?(L|LT)?3$/, /lantai 3|floor 3/i),
      actuator('MOTOR_UP', T('Kontaktor motor naik', 'Motor up contactor'), /^(KM|M|MOTOR|MTR|Y|Q)?_?(UP|NAIK|U)$/, /naik|up\b/i),
      actuator('MOTOR_DOWN', T('Kontaktor motor turun', 'Motor down contactor'), /^(KM|M|MOTOR|MTR|Y|Q)?_?(DOWN|DN|TURUN|D)$/, /turun|down/i),
      operator('CALL1', T('Tombol panggil lantai 1', 'Floor 1 call button'), /^(CALL|PB|BTN|PANGGIL|TOMBOL|C)_?(L|LT|F)?1$/, /panggil.*1|call.*1/i),
      operator('CALL2', T('Tombol panggil lantai 2', 'Floor 2 call button'), /^(CALL|PB|BTN|PANGGIL|TOMBOL|C)_?(L|LT|F)?2$/, /panggil.*2|call.*2/i),
      operator('CALL3', T('Tombol panggil lantai 3', 'Floor 3 call button'), /^(CALL|PB|BTN|PANGGIL|TOMBOL|C)_?(L|LT|F)?3$/, /panggil.*3|call.*3/i),
    ],
    invariants: [
      {
        id: 'both', severity: 'safety',
        say: T('Motor naik dan turun aktif bersamaan', 'Up and down commanded together'),
        fix: T('Pasang interlock: kontak NC MOTOR_DOWN di rung MOTOR_UP dan sebaliknya.', 'Interlock them: an NC MOTOR_DOWN contact in the MOTOR_UP rung and vice versa.'),
        bad: (_ps, cmd) => cmd('MOTOR_UP') && cmd('MOTOR_DOWN'),
      },
      {
        id: 'overtravel', severity: 'safety',
        say: T('Kabin didorong melewati lantai ujung', 'Car driven past an end floor'),
        fix: T('Matikan motor naik di sensor lantai teratas dan motor turun di sensor lantai terbawah, apa pun panggilannya.', 'Stop the up motor at the top floor sensor and the down motor at the bottom one, whatever the calls.'),
        holdMs: 300,
        bad: (ps, cmd) => (ps.y >= 1.999 && cmd('MOTOR_UP')) || (ps.y <= 0.001 && cmd('MOTOR_DOWN')),
      },
    ],
    script: [
      { at: 500, sig: 'CALL3', act: 'press', say: T('Panggil lantai 3', 'Call floor 3') },
      { at: 9_000, sig: 'CALL1', act: 'press', say: T('Panggil lantai 1', 'Call floor 1') },
      { at: 17_000, sig: 'CALL2', act: 'press', say: T('Panggil lantai 2', 'Call floor 2') },
    ],
    durMs: 26_000,
    checks: (r) => [
      ck((r.max.y ?? 0) >= 1.96, 'Kabin sampai lantai 3', 'The car reaches floor 3', `${((r.max.y ?? 0) + 1).toFixed(1)}`),
      ck((r.min.y ?? 2) <= 0.04, 'Kabin kembali ke lantai 1', 'The car returns to floor 1', `${((r.min.y ?? 0) + 1).toFixed(1)}`),
      ck(Math.abs((r.ps.y ?? 0) - 1) < 0.05, 'Kabin berhenti tepat di lantai 2', 'The car stops level at floor 2', `${((r.ps.y ?? 0) + 1).toFixed(1)}`),
    ],
    kpis: (r) => [
      kpi('Perjalanan naik', 'Up trips', r.starts.MOTOR_UP ?? 0),
      kpi('Perjalanan turun', 'Down trips', r.starts.MOTOR_DOWN ?? 0),
      kpi('Waktu motor jalan', 'Motor run time', sec((r.onMs.MOTOR_UP ?? 0) + (r.onMs.MOTOR_DOWN ?? 0))),
    ],
  },
  {
    id: 'gate',
    title: T('Pintu gerbang geser dengan photo-eye', 'Sliding gate with a photo-eye'),
    summary: T('Motor buka/tutup, limit di kedua ujung, photo-eye di jalur. Sebuah mobil lewat saat pintu terbuka.', 'Open/close motor, limits at both ends, a photo-eye across the way. A car drives through when the gate is open.'),
    plant: PLANTS.gate,
    signals: [
      sensor('LS_OPEN', T('Limit terbuka penuh', 'Fully-open limit'), /^(LS|SQ|LIM|LIMIT|SW|S)_?(OPEN|OPENED|BUKA|TERBUKA|FO|O)$/, /terbuka|opened|buka penuh|fully open/i),
      sensor('LS_CLOSED', T('Limit tertutup penuh', 'Fully-closed limit'), /^(LS|SQ|LIM|LIMIT|SW|S)_?(CLOSE|CLOSED|TUTUP|TERTUTUP|FC|C)$/, /tertutup|closed|fully closed/i),
      sensor('PHOTO', T('Photo-eye: ON bila ada halangan di jalur', 'Photo-eye: ON when something blocks the way'), /PHOTO|^PE\d*$|BEAM|EYE|OBST|SAFETY|^IR\d*$|HALANG/, /photo|halangan|obstacle|beam|safety/i, { optional: true }),
      actuator('M_OPEN', T('Motor buka', 'Open motor'), /^(M|KM|Y|MTR|MOTOR|Q)_?(OPEN|BUKA|UP|NAIK|O)$/, /buka|open/i),
      actuator('M_CLOSE', T('Motor tutup', 'Close motor'), /^(M|KM|Y|MTR|MOTOR|Q)_?(CLOSE|TUTUP|DOWN|TURUN|C)$/, /tutup|close/i),
      operator('OPEN', T('Tombol BUKA', 'OPEN button'), /^(PB|BTN|TOMBOL|S)?_?(OPEN|BUKA)$/, /tombol buka|open button/i),
      operator('CLOSE', T('Tombol TUTUP', 'CLOSE button'), /^(PB|BTN|TOMBOL|S)?_?(CLOSE|TUTUP)$/, /tombol tutup|close button/i),
    ],
    invariants: [
      {
        id: 'both', severity: 'safety',
        say: T('Motor buka dan tutup aktif bersamaan', 'Open and close commanded together'),
        fix: T('Pasang interlock NC antara M_OPEN dan M_CLOSE.', 'Interlock M_OPEN and M_CLOSE with NC contacts.'),
        bad: (_ps, cmd) => cmd('M_OPEN') && cmd('M_CLOSE'),
      },
      {
        id: 'crush', severity: 'safety',
        say: T('Pintu menutup mengenai mobil', 'The gate closes onto the car'),
        fix: T('Saat photo-eye ON, hentikan penutupan (dan sebaiknya buka kembali). Jangan izinkan TUTUP selama ada halangan.', 'When the photo-eye is ON, stop closing (preferably reopen). Never allow CLOSE while something blocks the way.'),
        bad: (ps) => ps.car >= 0.2 && ps.car <= 0.8 && ps.pos < 0.75,
      },
      {
        id: 'endstop', severity: 'process',
        say: T('Motor terus mendorong di ujung (limit diabaikan)', 'Motor keeps pushing at an end (limit ignored)'),
        fix: T('Matikan motor buka di limit terbuka dan motor tutup di limit tertutup.', 'Stop the open motor at the open limit and the close motor at the closed limit.'),
        holdMs: 1000,
        bad: (ps, cmd) => (ps.pos >= 1 && cmd('M_OPEN')) || (ps.pos <= 0 && cmd('M_CLOSE')),
      },
    ],
    script: [
      { at: 1_000, sig: 'OPEN', act: 'press', say: T('BUKA: mobil menunggu di depan', 'OPEN: a car waits outside') },
      { at: 7_200, sig: 'CLOSE', act: 'press', say: T('TUTUP ditekan saat mobil masih lewat', 'CLOSE pressed while the car is still passing') },
      { at: 13_000, sig: 'CLOSE', act: 'press', say: T('TUTUP setelah mobil lewat', 'CLOSE after the car has passed') },
      { at: 21_000, sig: 'OPEN', act: 'press', say: T('BUKA lagi', 'OPEN again') },
      { at: 28_000, sig: 'CLOSE', act: 'press', say: T('TUTUP', 'CLOSE') },
    ],
    durMs: 36_000,
    checks: (r) => [
      ck((r.ps.cars ?? 0) >= 1, 'Mobil berhasil lewat', 'The car gets through', `${r.ps.cars ?? 0}`),
      ck((r.starts.M_OPEN ?? 0) >= 2, 'Pintu terbuka dua kali', 'The gate opens twice', `${r.starts.M_OPEN ?? 0}×`),
      ck((r.ps.pos ?? 1) <= 0.02, 'Pintu akhirnya tertutup penuh', 'The gate ends fully closed', pct(1 - (r.ps.pos ?? 0))),
    ],
    kpis: (r) => [
      kpi('Siklus buka', 'Open strokes', r.starts.M_OPEN ?? 0),
      kpi('Siklus tutup', 'Close strokes', r.starts.M_CLOSE ?? 0),
      kpi('Waktu motor jalan', 'Motor run time', sec((r.onMs.M_OPEN ?? 0) + (r.onMs.M_CLOSE ?? 0))),
    ],
  },
];

export const SPEC_BY_ID: Record<string, PlantSpec> = Object.fromEntries(SPECS.map((s) => [s.id, s]));
