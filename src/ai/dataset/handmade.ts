import { B, CMP, CTU, MATH, NC, NO, OR, OUT, P, RST, SET, TON, k, tag } from '../../templates/dsl';
import type { Lang } from '../../i18n';
import { press, type DatasetEntry } from './types';

/* Programs written for the dataset. Each one follows the house rules (NC stops, interlocks, one writer per coil)
   and carries behaviour checks that must pass in the simulator before it can teach anything. */

const E = (e: Omit<DatasetEntry, 'source'>): DatasetEntry => ({ ...e, source: 'handmade' });

export const HANDMADE: DatasetEntry[] = [
  E({
    id: 'flasher',
    keywords: ['kedip', 'blink', 'flasher', 'flip flop', 'lampu', 'oscillator', 'timer'],
    prompts: { id: ['lampu kedip nyala 1 detik mati 1 detik selama saklar ON', 'buat flip flop lampu pakai 2 timer'], en: ['Flashing lamp, 1 s on / 1 s off while the switch is on'] },
    ioHint: 'RUN (saklar), LAMP (lampu)',
    holdout: true,
    build: (lang: Lang) => {
      const b = new B(lang);
      const run = b.input('RUN', b.L('Saklar kedip', 'Flasher switch'), 'switch');
      const ta = b.timer('T_ON', b.L('Fase nyala', 'On phase'));
      const tb = b.timer('T_OFF', b.L('Fase mati', 'Off phase'));
      const lamp = b.output('LAMP', b.L('Lampu kedip', 'Flashing lamp'));
      b.r([NO(run), NC(tb)], [TON(ta, 1000)], b.L('Timer nyala', 'On timer'), b.L('T_ON menghitung selama RUN aktif; direset oleh T_OFF sehingga berulang.', 'T_ON runs while RUN is on; T_OFF resets it so it repeats.'));
      b.r([NO(ta)], [TON(tb, 1000)], b.L('Timer mati', 'Off timer'), b.L('Setelah T_ON selesai, T_OFF menghitung fase mati.', 'After T_ON, T_OFF times the off phase.'));
      b.r([NO(run), NC(ta)], [OUT(lamp)], b.L('Lampu', 'Lamp'), b.L('Lampu menyala selama fase nyala (T_ON belum selesai).', 'The lamp is on during the on phase (T_ON not done).'));
      return b.project(b.L('Lampu kedip', 'Flashing lamp'), '', 'flasher');
    },
    checks: [{ do: { RUN: true }, wait: 500, expect: { LAMP: true } }, { wait: 1000, expect: { LAMP: false } }, { wait: 1000, expect: { LAMP: true } }, { do: { RUN: false }, wait: 50, expect: { LAMP: false } }],
  }),
  E({
    id: 'on-delay',
    keywords: ['tunda', 'delay', 'on delay', 'timer', 'lampu', 'ton'],
    prompts: { id: ['lampu menyala 5 detik setelah saklar ON, mati langsung saat saklar OFF', 'timer on delay sederhana'], en: ['Lamp turns on 5 s after the switch, off immediately'] },
    build: (lang) => {
      const b = new B(lang);
      const sw = b.input('SW', b.L('Saklar', 'Switch'), 'switch');
      const t = b.timer('T_DELAY', b.L('Tunda nyala', 'On delay'));
      const lamp = b.output('LAMP', b.L('Lampu', 'Lamp'));
      b.r([NO(sw)], [TON(t, 5000)], b.L('Tunda', 'Delay'), b.L('Timer menghitung 5 detik selama saklar ON.', 'The timer counts 5 s while the switch is on.'));
      b.r([NO(t)], [OUT(lamp)], b.L('Lampu', 'Lamp'), b.L('Lampu menyala saat timer selesai; saklar OFF mereset timer dan lampu.', 'The lamp is on once the timer is done; switching off resets both.'));
      return b.project(b.L('Tunda nyala', 'On delay'), '', 'on-delay');
    },
    checks: [{ do: { SW: true }, wait: 4800, expect: { LAMP: false } }, { wait: 300, expect: { LAMP: true } }, { do: { SW: false }, wait: 20, expect: { LAMP: false } }],
  }),
  E({
    id: 'fan-runon',
    keywords: ['kipas', 'fan', 'off delay', 'run on', 'tunda mati', 'exhaust', 'timer'],
    prompts: { id: ['kipas exhaust tetap jalan 10 detik setelah saklar dimatikan', 'off delay kipas pakai timer'], en: ['Exhaust fan keeps running 10 s after the switch is turned off'] },
    ioHint: 'SW (saklar), FAN (kipas)',
    holdout: true,
    build: (lang) => {
      const b = new B(lang);
      const sw = b.input('SW', b.L('Saklar kipas', 'Fan switch'), 'switch');
      const t = b.timer('T_RUNON', b.L('Waktu jalan setelah OFF', 'Run-on time'));
      const fan = b.output('FAN', b.L('Kontaktor kipas', 'Fan contactor'));
      b.r([OR(NO(sw), [NO(fan), NC(t)])], [OUT(fan)], b.L('Kipas', 'Fan'), b.L('Kipas jalan saat saklar ON, dan mengunci dirinya sampai timer run-on selesai.', 'The fan runs with the switch on and holds itself until the run-on timer is done.'));
      b.r([NC(sw), NO(fan)], [TON(t, 10000)], b.L('Run-on', 'Run-on'), b.L('Setelah saklar OFF, timer menghitung 10 detik sebelum kipas mati.', 'After switch-off the timer counts 10 s before the fan stops.'));
      return b.project(b.L('Kipas run-on', 'Fan run-on'), '', 'fan-runon');
    },
    checks: [{ do: { SW: true }, wait: 100, expect: { FAN: true } }, { do: { SW: false }, wait: 9800, expect: { FAN: true } }, { wait: 300, expect: { FAN: false } }],
  }),
  E({
    id: 'two-hand',
    keywords: ['dua tangan', 'two hand', 'press', 'safety', 'mesin press', 'keselamatan'],
    prompts: { id: ['kontrol dua tangan untuk mesin press: dua tombol harus ditekan bersamaan dalam 0,5 detik', 'two hand safety pakai PLC'], en: ['Two-hand control for a press: both buttons within 0.5 s, release either to stop'] },
    build: (lang) => {
      const b = new B(lang);
      const b1 = b.input('PB_L', b.L('Tombol tangan kiri', 'Left-hand button'));
      const b2 = b.input('PB_R', b.L('Tombol tangan kanan', 'Right-hand button'));
      const es = b.input('ESTOP', b.L('Emergency stop, ON saat ditekan', 'Emergency stop, ON when pressed'), 'switch');
      const t = b.timer('T_WIN', b.L('Jendela waktu 0,5 s', '0.5 s window'));
      const press_ = b.output('PRESS', b.L('Valve turun press', 'Press down valve'));
      b.r([OR(NO(b1), NO(b2)), NC(press_)], [TON(t, 500)], b.L('Jendela waktu', 'Time window'), b.L('Saat tombol pertama ditekan, ada 0,5 detik untuk menekan tombol kedua.', 'Once the first button is pressed there is 0.5 s to press the second.'));
      b.r([NO(b1), NO(b2), OR(NC(t), NO(press_)), NC(es)], [OUT(press_)], b.L('Press', 'Press'), b.L('Press hanya jalan jika kedua tombol ditekan dalam jendela waktu dan ditahan terus; lepas salah satu = berhenti.', 'The press runs only if both buttons are pressed within the window and held; release either and it stops.'));
      return b.project(b.L('Kontrol dua tangan', 'Two-hand control'), '', 'two-hand');
    },
    checks: [{ do: { PB_L: true }, wait: 200 }, { do: { PB_R: true }, wait: 100, expect: { PRESS: true }, why: 'both within the window' }, { do: { PB_R: false }, wait: 50, expect: { PRESS: false } },
      { do: { PB_L: false }, wait: 50 }, { do: { PB_L: true }, wait: 900 }, { do: { PB_R: true }, wait: 100, expect: { PRESS: false }, why: 'too late: blocked' }],
  }),
  E({
    id: 'auto-door',
    keywords: ['pintu otomatis', 'automatic door', 'sensor', 'limit switch', 'buka', 'tutup', 'motor'],
    prompts: { id: ['pintu otomatis: buka saat sensor mendeteksi orang, tutup 5 detik setelah sepi, buka lagi jika ada orang saat menutup', 'pintu geser otomatis dengan limit switch'], en: ['Automatic door: opens on a person, closes 5 s after clear, reopens if someone arrives while closing'] },
    build: (lang) => {
      const b = new B(lang);
      const sens = b.input('SENSOR', b.L('Sensor orang', 'Person sensor'), 'switch');
      const lo = b.input('LS_OPEN', b.L('Limit pintu terbuka', 'Door open limit'), 'switch');
      const lc = b.input('LS_CLOSED', b.L('Limit pintu tertutup', 'Door closed limit'), 'switch');
      const m = b.mem('M_OPEN', b.L('Perintah buka', 'Open command'));
      const t = b.timer('T_HOLD', b.L('Tahan terbuka', 'Hold open'));
      const mo = b.output('MOTOR_OPEN', b.L('Motor buka', 'Motor open'));
      const mc = b.output('MOTOR_CLOSE', b.L('Motor tutup', 'Motor close'));
      b.r([NO(sens)], [SET(m)], b.L('Ada orang', 'Person'), b.L('Sensor menyimpan perintah buka.', 'The sensor latches the open command.'));
      b.r([NO(lo), NC(sens)], [TON(t, 5000)], b.L('Tahan terbuka', 'Hold open'), b.L('Pintu menunggu 5 detik setelah sepi.', 'The door waits 5 s once clear.'));
      b.r([NO(t)], [RST(m)], b.L('Selesai tahan', 'Hold done'), b.L('Setelah 5 detik, perintah buka dihapus sehingga pintu menutup.', 'After 5 s the open command clears so the door closes.'));
      b.r([NO(m), NC(lo), NC(mc)], [OUT(mo)], b.L('Motor buka', 'Motor open'), b.L('Buka sampai limit terbuka, dengan interlock ke motor tutup.', 'Open until the open limit, interlocked with motor close.'));
      b.r([NC(m), NC(lc), NC(sens), NC(mo)], [OUT(mc)], b.L('Motor tutup', 'Motor close'), b.L('Tutup sampai limit tertutup; sensor orang langsung menghentikan penutupan.', 'Close until the closed limit; the person sensor stops closing at once.'));
      return b.project(b.L('Pintu otomatis', 'Automatic door'), '', 'auto-door');
    },
    checks: [{ do: { LS_CLOSED: true }, wait: 50, expect: { MOTOR_CLOSE: false } }, { do: { SENSOR: true }, wait: 50, expect: { MOTOR_OPEN: true } }, { do: { LS_CLOSED: false, LS_OPEN: true }, wait: 50, expect: { MOTOR_OPEN: false } },
      { do: { SENSOR: false }, wait: 5200, expect: { MOTOR_CLOSE: true } }, { do: { LS_OPEN: false, SENSOR: true }, wait: 50, expect: { MOTOR_CLOSE: false, MOTOR_OPEN: true }, why: 'reopens for a person' }],
  }),
  E({
    id: 'compressor',
    keywords: ['kompresor', 'compressor', 'pressure switch', 'tekanan', 'minimum run', 'motor'],
    prompts: { id: ['kompresor jalan saat tekanan rendah dari pressure switch, minimal jalan 20 detik, ada overload', 'kontrol kompresor angin otomatis'], en: ['Compressor runs on low pressure from a pressure switch, at least 20 s per start, with overload'] },
    build: (lang) => {
      const b = new B(lang);
      const auto = b.input('AUTO', b.L('Selector auto', 'Auto selector'), 'switch');
      const ps = b.input('PS', b.L('Pressure switch, ON saat tekanan cukup', 'Pressure switch, ON when pressure is reached'), 'switch');
      const ol = b.input('OL', b.L('Overload, ON saat trip', 'Overload, ON when tripped'), 'switch');
      const t = b.timer('T_MIN', b.L('Waktu jalan minimum', 'Minimum run time'));
      const km = b.output('KM', b.L('Kontaktor kompresor', 'Compressor contactor'));
      b.r([NO(auto), NC(ol), OR(NC(ps), [NO(km), NC(t)])], [OUT(km)], b.L('Kompresor', 'Compressor'), b.L('Jalan saat tekanan kurang, dan minimal 20 detik setiap start supaya motor tidak sering start-stop.', 'Runs when pressure is low, and at least 20 s each start so the motor does not short-cycle.'));
      b.r([NO(km)], [TON(t, 20000)], b.L('Minimum run', 'Minimum run'), b.L('Timer jalan minimum.', 'Minimum run timer.'));
      return b.project(b.L('Kompresor', 'Compressor'), '', 'compressor');
    },
    checks: [{ do: { AUTO: true, PS: false }, wait: 50, expect: { KM: true } }, { do: { PS: true }, wait: 5000, expect: { KM: true }, why: 'minimum run' }, { wait: 15500, expect: { KM: false } }, { do: { PS: false, OL: true }, wait: 50, expect: { KM: false } }],
  }),
  E({
    id: 'lead-lag',
    keywords: ['pompa bergantian', 'alternating pump', 'lead lag', 'dua pompa', 'duty standby', 'pompa'],
    prompts: { id: ['dua pompa bergantian setiap kali ada permintaan, jika satu trip yang lain menggantikan', 'pompa duty standby alternating'], en: ['Two pumps alternating on each demand; if one trips the other takes over'] },
    build: (lang) => {
      const b = new B(lang);
      const dem = b.input('DEMAND', b.L('Permintaan pompa (pelampung)', 'Pump demand (float)'), 'switch');
      const ol1 = b.input('OL1', b.L('Trip pompa 1', 'Pump 1 trip'), 'switch');
      const ol2 = b.input('OL2', b.L('Trip pompa 2', 'Pump 2 trip'), 'switch');
      const pulse = b.mem('M_PULSE', b.L('Pulsa akhir permintaan', 'End-of-demand pulse'));
      const sel = b.mem('M_SEL', b.L('Giliran pompa 2', 'Pump 2 turn'));
      const p1 = b.output('PUMP1', b.L('Pompa 1', 'Pump 1'));
      const p2 = b.output('PUMP2', b.L('Pompa 2', 'Pump 2'));
      b.r([P(dem)], [OUT(pulse)], b.L('Pulsa', 'Pulse'), b.L('Satu pulsa setiap kali permintaan baru muncul.', 'One pulse each time a new demand appears.'));
      b.r([OR([NO(pulse), NC(sel)], [NC(pulse), NO(sel)])], [OUT(sel)], b.L('Ganti giliran', 'Swap duty'), b.L('Rangkaian toggle: setiap pulsa membalik giliran pompa.', 'Toggle circuit: each pulse swaps the duty pump.'));
      b.r([NO(dem), NC(ol1), OR(NC(sel), NO(ol2))], [OUT(p1)], b.L('Pompa 1', 'Pump 1'), b.L('Pompa 1 jalan pada gilirannya, atau menggantikan pompa 2 yang trip.', 'Pump 1 runs on its turn, or covers for a tripped pump 2.'));
      b.r([NO(dem), NC(ol2), OR(NO(sel), NO(ol1))], [OUT(p2)], b.L('Pompa 2', 'Pump 2'), b.L('Pompa 2 jalan pada gilirannya, atau menggantikan pompa 1 yang trip.', 'Pump 2 runs on its turn, or covers for a tripped pump 1.'));
      return b.project(b.L('Pompa bergantian', 'Alternating pumps'), '', 'lead-lag');
    },
    checks: [{ do: { DEMAND: true }, wait: 50 }, { wait: 50, expect: { PUMP2: true, PUMP1: false } }, { do: { DEMAND: false }, wait: 50 }, { do: { DEMAND: true }, wait: 50, expect: { PUMP1: true, PUMP2: false }, why: 'alternates' },
      { do: { OL1: true }, wait: 50, expect: { PUMP1: false, PUMP2: true }, why: 'standby takes over' }],
  }),
  E({
    id: 'reject',
    keywords: ['reject', 'buang produk', 'cacat', 'conveyor', 'pusher', 'silinder', 'sensor'],
    prompts: { id: ['conveyor dengan pembuangan produk cacat: sensor cacat, silinder pendorong aktif 2 detik kemudian selama 0,5 detik', 'reject produk NG di conveyor'], en: ['Conveyor reject: a defect sensor fires a pusher 2 s later for 0.5 s'] },
    build: (lang) => {
      const b = new B(lang);
      const run = b.input('RUN', b.L('Saklar conveyor', 'Conveyor switch'), 'switch');
      const bad = b.input('BAD', b.L('Sensor produk cacat', 'Defect sensor'), 'sensor');
      const m = b.mem('M_BAD', b.L('Produk cacat sedang lewat', 'Defect in transit'));
      const tt = b.timer('T_TRAVEL', b.L('Waktu tempuh ke pendorong', 'Travel time to pusher'));
      const tp = b.timer('T_PUSH', b.L('Lama dorong', 'Push time'));
      const motor = b.output('MOTOR', b.L('Motor conveyor', 'Conveyor motor'));
      const rej = b.output('REJECT', b.L('Solenoid pendorong', 'Pusher solenoid'));
      b.r([NO(run)], [OUT(motor)], b.L('Conveyor', 'Conveyor'), b.L('Conveyor jalan selama saklar ON.', 'The conveyor runs while the switch is on.'));
      b.r([NO(run), P(bad)], [SET(m)], b.L('Catat cacat', 'Note defect'), b.L('Tepi naik sensor cacat mencatat ada produk yang harus dibuang.', 'The defect sensor rising edge notes a product to reject.'));
      b.r([NO(m), NO(run)], [TON(tt, 2000)], b.L('Tempuh', 'Travel'), b.L('Tunggu produk sampai di depan pendorong (2 detik).', 'Wait for the product to reach the pusher (2 s).'));
      b.r([NO(tt)], [OUT(rej), TON(tp, 500)], b.L('Dorong', 'Push'), b.L('Pendorong aktif dan T_PUSH menghitung 0,5 detik.', 'The pusher fires and T_PUSH counts 0.5 s.'));
      b.r([NO(tp)], [RST(m)], b.L('Selesai', 'Done'), b.L('Setelah didorong, catatan dihapus dan semua timer kembali nol.', 'After pushing, the note clears and the timers return to zero.'));
      return b.project(b.L('Reject conveyor', 'Conveyor reject'), '', 'reject');
    },
    checks: [{ do: { RUN: true }, wait: 50, expect: { MOTOR: true } }, ...press('BAD'), { wait: 1800, expect: { REJECT: false } }, { wait: 200, expect: { REJECT: true } }, { wait: 600, expect: { REJECT: false } }],
  }),
  E({
    id: 'conveyor-chain',
    keywords: ['dua conveyor', 'conveyor berantai', 'interlock', 'urutan start', 'cascade', 'motor'],
    prompts: { id: ['dua conveyor berantai: conveyor 2 (hilir) start dulu, conveyor 1 menyusul 3 detik, jika conveyor 2 trip conveyor 1 ikut berhenti', 'interlock conveyor hulu hilir'], en: ['Two chained conveyors: downstream C2 starts first, C1 3 s later; C2 trip stops C1'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('START', b.L('Tombol start', 'Start button'));
      const stop = b.input('STOP', b.L('Tombol stop', 'Stop button'));
      const ol1 = b.input('OL1', b.L('Trip conveyor 1', 'Conveyor 1 trip'), 'switch');
      const ol2 = b.input('OL2', b.L('Trip conveyor 2', 'Conveyor 2 trip'), 'switch');
      const run = b.mem('M_RUN', b.L('Sistem jalan', 'System running'));
      const t = b.timer('T_C1', b.L('Tunda conveyor 1', 'Conveyor 1 delay'));
      const c1 = b.output('CONV1', b.L('Conveyor 1 (hulu)', 'Conveyor 1 (upstream)'));
      const c2 = b.output('CONV2', b.L('Conveyor 2 (hilir)', 'Conveyor 2 (downstream)'));
      b.r([OR(NO(start), NO(run)), NC(stop)], [OUT(run)], b.L('Sistem', 'System'), b.L('START/STOP dengan self-holding.', 'START/STOP with self-holding.'));
      b.r([NO(run), NC(ol2)], [OUT(c2), TON(t, 3000)], b.L('Conveyor 2', 'Conveyor 2'), b.L('Conveyor hilir start dulu supaya material tidak menumpuk; T_C1 mulai menghitung.', 'The downstream conveyor starts first so material never piles up; T_C1 starts.'));
      b.r([NO(t), NO(c2), NC(ol1)], [OUT(c1)], b.L('Conveyor 1', 'Conveyor 1'), b.L('Conveyor hulu hanya jalan jika conveyor 2 jalan.', 'The upstream conveyor runs only while conveyor 2 runs.'));
      return b.project(b.L('Conveyor berantai', 'Chained conveyors'), '', 'conveyor-chain');
    },
    checks: [...press('START'), { wait: 100, expect: { CONV2: true, CONV1: false } }, { wait: 3000, expect: { CONV1: true } }, { do: { OL2: true }, wait: 50, expect: { CONV1: false, CONV2: false } }],
  }),
  E({
    id: 'washer',
    keywords: ['mesin cuci', 'washing machine', 'cuci', 'bilas', 'peras', 'spin', 'sequence', 'bolak balik'],
    prompts: { id: ['mesin cuci sederhana: isi air, cuci 20 detik putar bolak balik tiap 3 detik, buang air, peras 10 detik', 'sequence mesin cuci pakai PLC'], en: ['Simple washer: fill, wash 20 s alternating every 3 s, drain, spin 10 s'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('START', b.L('Mulai', 'Start'));
      const stop = b.input('STOP', b.L('Batal', 'Abort'));
      const full = b.input('LS_FULL', b.L('Air penuh', 'Water full'), 'switch');
      const empty = b.input('LS_EMPTY', b.L('Tabung kosong', 'Drum empty'), 'switch');
      const s = ['S_FILL', 'S_WASH', 'S_DRAIN', 'S_SPIN'].map((n, i) => b.mem(n, [b.L('Isi', 'Fill'), b.L('Cuci', 'Wash'), b.L('Buang', 'Drain'), b.L('Peras', 'Spin')][i]));
      const tw = b.timer('T_WASH', b.L('Lama cuci', 'Wash time'));
      const ta = b.timer('T_A', b.L('Putar kanan', 'Turn right'));
      const tb = b.timer('T_B', b.L('Putar kiri', 'Turn left'));
      const ts = b.timer('T_SPIN', b.L('Lama peras', 'Spin time'));
      const vin = b.output('V_IN', b.L('Valve air masuk', 'Water inlet valve'));
      const pump = b.output('DRAIN_PUMP', b.L('Pompa buang', 'Drain pump'));
      const mr = b.output('MOTOR_R', b.L('Motor putar kanan', 'Motor right'));
      const ml = b.output('MOTOR_L', b.L('Motor putar kiri', 'Motor left'));
      const spin = b.output('SPIN', b.L('Motor peras kecepatan tinggi', 'High-speed spin'));
      b.r([P(start), ...s.map((x) => NC(x))], [SET(s[0])], b.L('Mulai', 'Start'), b.L('START memulai langkah isi bila mesin diam.', 'START begins filling when idle.'));
      b.r([NO(s[0]), NO(full)], [SET(s[1]), RST(s[0])], b.L('Isi → cuci', 'Fill → wash'), b.L('Air penuh, mulai mencuci.', 'Water full, start washing.'));
      b.r([NO(s[1])], [TON(tw, 20000)], b.L('Timer cuci', 'Wash timer'), b.L('Lama mencuci 20 detik.', 'Washing lasts 20 s.'));
      b.r([NO(s[1]), NC(tb)], [TON(ta, 3000)], b.L('Osilator 1', 'Oscillator 1'), b.L('Dua timer bergantian membuat putaran bolak-balik tiap 3 detik.', 'Two timers alternate to reverse every 3 s.'));
      b.r([NO(ta)], [TON(tb, 3000)], b.L('Osilator 2', 'Oscillator 2'), b.L('Fase putar kiri.', 'Left-turn phase.'));
      b.r([NO(s[1]), NO(tw)], [SET(s[2]), RST(s[1])], b.L('Cuci → buang', 'Wash → drain'), b.L('Selesai mencuci, buang air.', 'Washing done, drain.'));
      b.r([NO(s[2]), NO(empty)], [SET(s[3]), RST(s[2])], b.L('Buang → peras', 'Drain → spin'), b.L('Tabung kosong, mulai memeras.', 'Drum empty, start spinning.'));
      b.r([NO(s[3])], [TON(ts, 10000)], b.L('Timer peras', 'Spin timer'), b.L('Memeras 10 detik.', 'Spin 10 s.'));
      b.r([OR([NO(s[3]), NO(ts)], NO(stop))], s.map((x) => RST(x)), b.L('Selesai / batal', 'Done / abort'), b.L('Setelah peras selesai atau STOP ditekan, semua langkah berhenti.', 'After spinning or on STOP, every step ends.'));
      b.r([NO(s[0])], [OUT(vin)], b.L('Valve masuk', 'Inlet valve'), b.L('Valve terbuka di langkah isi.', 'Open in the fill step.'));
      b.r([NO(s[1]), NC(ta), NC(ml)], [OUT(mr)], b.L('Putar kanan', 'Turn right'), b.L('Putar kanan pada fase pertama, dengan interlock ke putar kiri.', 'Turn right in the first phase, interlocked with left.'));
      b.r([NO(s[1]), NO(ta), NC(mr)], [OUT(ml)], b.L('Putar kiri', 'Turn left'), b.L('Putar kiri pada fase kedua.', 'Turn left in the second phase.'));
      b.r([OR(NO(s[2]), NO(s[3]))], [OUT(pump)], b.L('Pompa buang', 'Drain pump'), b.L('Pompa buang aktif saat membuang dan memeras.', 'The drain pump runs while draining and spinning.'));
      b.r([NO(s[3])], [OUT(spin)], b.L('Peras', 'Spin'), b.L('Motor kecepatan tinggi di langkah peras.', 'High-speed motor in the spin step.'));
      return b.project(b.L('Mesin cuci', 'Washing machine'), '', 'washer');
    },
    checks: [...press('START'), { wait: 50, expect: { V_IN: true } }, { do: { LS_FULL: true }, wait: 100, expect: { V_IN: false, MOTOR_R: true } }, { wait: 3200, expect: { MOTOR_R: false, MOTOR_L: true }, why: 'reverses' },
      { wait: 17000, expect: { DRAIN_PUMP: true, MOTOR_L: false, MOTOR_R: false } }, { do: { LS_FULL: false, LS_EMPTY: true }, wait: 100, expect: { SPIN: true } }, { wait: 10200, expect: { SPIN: false, DRAIN_PUMP: false } }],
  }),
  E({
    id: 'garage-door',
    keywords: ['pintu garasi', 'garage door', 'rolling door', 'photocell', 'sensor penghalang', 'limit switch', 'naik turun'],
    prompts: { id: ['pintu garasi dengan tombol buka, tutup, stop, limit atas bawah, dan sensor penghalang yang membalik pintu saat menutup', 'rolling door otomatis dengan safety photocell'], en: ['Garage door with open/close/stop, top/bottom limits and a photo-eye that reverses while closing'] },
    ioHint: 'OPEN, CLOSE, STOP, LS_OPEN, LS_CLOSED, PHOTO (input); MOTOR_UP, MOTOR_DOWN (output)',
    holdout: true,
    build: (lang) => {
      const b = new B(lang);
      const op = b.input('OPEN', b.L('Tombol buka', 'Open button'));
      const cl = b.input('CLOSE', b.L('Tombol tutup', 'Close button'));
      const st = b.input('STOP', b.L('Tombol stop', 'Stop button'));
      const lo = b.input('LS_OPEN', b.L('Limit atas', 'Top limit'), 'switch');
      const lc = b.input('LS_CLOSED', b.L('Limit bawah', 'Bottom limit'), 'switch');
      const ph = b.input('PHOTO', b.L('Sensor penghalang, ON saat terhalang', 'Photo-eye, ON when blocked'), 'switch');
      const rev = b.mem('M_REV', b.L('Balik karena penghalang', 'Reversing for obstacle'));
      const up = b.output('MOTOR_UP', b.L('Motor naik', 'Motor up'));
      const dn = b.output('MOTOR_DOWN', b.L('Motor turun', 'Motor down'));
      b.r([NO(ph), NO(dn)], [SET(rev)], b.L('Penghalang', 'Obstacle'), b.L('Jika terhalang saat menutup, catat perintah balik.', 'If blocked while closing, note a reversal.'));
      b.r([OR(NO(lo), NO(st))], [RST(rev)], b.L('Hapus balik', 'Clear reversal'), b.L('Perintah balik selesai saat pintu terbuka penuh atau STOP.', 'The reversal ends at the top or on STOP.'));
      b.r([OR(NO(cl), NO(dn)), NC(st), NC(lc), NC(ph), NC(rev), NC(up), NC(op)], [OUT(dn)], b.L('Turun', 'Down'), b.L('Turun dengan self-holding sampai limit bawah; penghalang, STOP, atau tombol buka menghentikannya.', 'Down with self-holding to the bottom limit; obstacle, STOP or open stops it.'));
      b.r([OR(NO(op), NO(up), NO(rev)), NC(st), NC(lo), NC(dn)], [OUT(up)], b.L('Naik', 'Up'), b.L('Naik dengan self-holding sampai limit atas, termasuk saat membalik karena penghalang.', 'Up with self-holding to the top limit, also when reversing for an obstacle.'));
      return b.project(b.L('Pintu garasi', 'Garage door'), '', 'garage-door');
    },
    checks: [{ do: { LS_OPEN: true }, wait: 20 }, ...press('CLOSE'), { do: { LS_OPEN: false }, wait: 50, expect: { MOTOR_DOWN: true } }, { do: { PHOTO: true }, wait: 50, expect: { MOTOR_DOWN: false, MOTOR_UP: true }, why: 'reverses on obstacle' },
      { do: { PHOTO: false, LS_OPEN: true }, wait: 50, expect: { MOTOR_UP: false } }],
  }),
  E({
    id: 'pedestrian',
    keywords: ['penyeberangan', 'pedestrian', 'zebra cross', 'lampu lalu lintas', 'tombol', 'pejalan kaki'],
    prompts: { id: ['lampu penyeberangan pejalan kaki: mobil hijau terus, tombol ditekan → kuning 3 detik → merah dan lampu jalan 10 detik', 'pelican crossing sederhana'], en: ['Pedestrian crossing: cars green until the button, then 3 s yellow, then red with walk for 10 s'] },
    ioHint: 'PB_CROSS (input); CAR_GREEN, CAR_YELLOW, CAR_RED, WALK, DONT_WALK (output)',
    holdout: true,
    build: (lang) => {
      const b = new B(lang);
      const pb = b.input('PB_CROSS', b.L('Tombol penyeberangan', 'Crossing button'));
      const req = b.mem('M_REQ', b.L('Ada permintaan menyeberang', 'Crossing requested'));
      const ty = b.timer('T_YELLOW', b.L('Lama kuning', 'Yellow time'));
      const tw = b.timer('T_WALK', b.L('Lama menyeberang', 'Walk time'));
      const g = b.output('CAR_GREEN', b.L('Hijau mobil', 'Car green'));
      const y = b.output('CAR_YELLOW', b.L('Kuning mobil', 'Car yellow'));
      const r = b.output('CAR_RED', b.L('Merah mobil', 'Car red'));
      const w = b.output('WALK', b.L('Lampu jalan (pejalan kaki)', 'Walk lamp'));
      const dw = b.output('DONT_WALK', b.L('Lampu jangan jalan', "Don't walk lamp"));
      b.r([NO(pb)], [SET(req)], b.L('Permintaan', 'Request'), b.L('Tombol menyimpan permintaan menyeberang.', 'The button stores a crossing request.'));
      b.r([NO(req)], [TON(ty, 3000)], b.L('Kuning', 'Yellow'), b.L('Mobil diberi kuning 3 detik.', 'Cars get 3 s of yellow.'));
      b.r([NO(ty)], [TON(tw, 10000)], b.L('Menyeberang', 'Walk'), b.L('Setelah kuning, pejalan kaki menyeberang 10 detik.', 'After yellow, pedestrians walk for 10 s.'));
      b.r([NO(tw)], [RST(req)], b.L('Selesai', 'Done'), b.L('Waktu menyeberang habis, kembali hijau untuk mobil.', 'Walk time over, back to green for cars.'));
      b.r([NC(req)], [OUT(g)], b.L('Hijau', 'Green'), b.L('Mobil hijau jika tidak ada permintaan.', 'Cars are green with no request.'));
      b.r([NO(req), NC(ty)], [OUT(y)], b.L('Kuning', 'Yellow'), b.L('Kuning selama T_YELLOW berjalan.', 'Yellow while T_YELLOW runs.'));
      b.r([NO(ty)], [OUT(r), OUT(w)], b.L('Merah + jalan', 'Red + walk'), b.L('Mobil merah dan pejalan kaki boleh jalan.', 'Cars red and pedestrians may walk.'));
      b.r([NC(w)], [OUT(dw)], b.L('Jangan jalan', "Don't walk"), b.L('Lampu jangan jalan menyala selain saat menyeberang.', "Don't walk is on except during the walk phase."));
      return b.project(b.L('Penyeberangan', 'Pedestrian crossing'), '', 'pedestrian');
    },
    checks: [{ wait: 50, expect: { CAR_GREEN: true, DONT_WALK: true } }, ...press('PB_CROSS'), { wait: 100, expect: { CAR_YELLOW: true, CAR_GREEN: false } }, { wait: 3000, expect: { CAR_RED: true, WALK: true } }, { wait: 10100, expect: { CAR_GREEN: true, WALK: false } }],
  }),
  E({
    id: 'packaging',
    keywords: ['packaging', 'kemas', 'kardus', 'counter', 'pusher', 'ganti box', 'hitung'],
    prompts: { id: ['mesin kemas: hitung 12 produk, conveyor berhenti, pendorong mendorong kardus 2 detik, lalu hitungan reset otomatis', 'packaging 12 pcs per box'], en: ['Packing: count 12 items, stop the belt, push the box out for 2 s, auto-reset the count'] },
    ioHint: 'RUN, SENSOR (input); MOTOR, PUSHER (output)',
    holdout: true,
    build: (lang) => {
      const b = new B(lang);
      const run = b.input('RUN', b.L('Saklar mesin', 'Machine switch'), 'switch');
      const sens = b.input('SENSOR', b.L('Sensor produk masuk kardus', 'Item-in-box sensor'), 'sensor');
      const c = b.counter('C_ITEMS', b.L('Isi kardus', 'Box count'));
      const tp = b.timer('T_PUSH', b.L('Lama dorong', 'Push time'));
      const motor = b.output('MOTOR', b.L('Conveyor produk', 'Item conveyor'));
      const pusher = b.output('PUSHER', b.L('Pendorong kardus', 'Box pusher'));
      b.r([NO(run), NC(c)], [OUT(motor)], b.L('Conveyor', 'Conveyor'), b.L('Conveyor jalan sampai kardus penuh.', 'The conveyor runs until the box is full.'));
      b.r([NO(run), NO(sens)], [CTU(c, 12, tp)], b.L('Hitung', 'Count'), b.L('Setiap produk menambah hitungan; T_PUSH mereset hitungan setelah kardus didorong.', 'Each item adds one; T_PUSH resets the count after the box is pushed.'));
      b.r([NO(c)], [TON(tp, 2000)], b.L('Timer dorong', 'Push timer'), b.L('Kardus penuh, dorong selama 2 detik.', 'Box full, push for 2 s.'));
      b.r([NO(c), NC(tp)], [OUT(pusher)], b.L('Pendorong', 'Pusher'), b.L('Pendorong aktif selama T_PUSH belum selesai.', 'The pusher is on until T_PUSH is done.'));
      return b.project(b.L('Mesin kemas', 'Packing machine'), '', 'packaging');
    },
    checks: [{ do: { RUN: true }, wait: 50, expect: { MOTOR: true } }, ...Array.from({ length: 12 }, () => press('SENSOR')).flat(), { wait: 50, expect: { MOTOR: false, PUSHER: true } }, { wait: 2100, expect: { PUSHER: false, MOTOR: true }, why: 'count reset automatically' }],
  }),
  E({
    id: 'estop-reset',
    keywords: ['emergency stop', 'e-stop', 'reset', 'keselamatan', 'safety', 'motor', 'start stop'],
    prompts: { id: ['motor dengan emergency stop yang harus di-reset dulu sebelum bisa start lagi, ada lampu e-stop', 'rangkaian safety estop dan tombol reset'], en: ['Motor with an emergency stop that must be reset before restarting, with an E-stop lamp'] },
    ioHint: 'ESTOP (saklar, ON saat ditekan), RESET, START, STOP (input); KM1, H_ESTOP (output)',
    holdout: true,
    build: (lang) => {
      const b = new B(lang);
      const es = b.input('ESTOP', b.L('Emergency stop, ON saat ditekan', 'Emergency stop, ON when pressed'), 'switch');
      const rs = b.input('RESET', b.L('Tombol reset safety', 'Safety reset button'));
      const start = b.input('START', b.L('Tombol start', 'Start button'));
      const stop = b.input('STOP', b.L('Tombol stop', 'Stop button'));
      const safe = b.mem('M_SAFE', b.L('Sistem aman (sudah di-reset)', 'System safe (reset done)'));
      const km = b.output('KM1', b.L('Kontaktor motor', 'Motor contactor'));
      const lamp = b.output('H_ESTOP', b.L('Lampu e-stop', 'E-stop lamp'));
      b.r([NO(es)], [RST(safe)], b.L('E-stop', 'E-stop'), b.L('E-stop menghapus status aman.', 'E-stop clears the safe state.'));
      b.r([NO(rs), NC(es)], [SET(safe)], b.L('Reset', 'Reset'), b.L('RESET hanya berlaku jika e-stop sudah dilepas.', 'RESET only works once the E-stop is released.'));
      b.r([OR(NO(start), NO(km)), NC(stop), NO(safe)], [OUT(km)], b.L('Motor', 'Motor'), b.L('Motor start-stop biasa, tetapi hanya saat sistem aman.', 'Normal start/stop, only while the system is safe.'));
      b.r([NC(safe)], [OUT(lamp)], b.L('Lampu e-stop', 'E-stop lamp'), b.L('Menyala sampai reset dilakukan.', 'On until reset.'));
      return b.project(b.L('E-stop dengan reset', 'E-stop with reset'), '', 'estop-reset');
    },
    checks: [...press('RESET'), ...press('START'), { wait: 50, expect: { KM1: true } }, { do: { ESTOP: true }, wait: 50, expect: { KM1: false, H_ESTOP: true } }, { do: { ESTOP: false }, wait: 50 }, ...press('START'), { wait: 50, expect: { KM1: false }, why: 'needs reset first' }, ...press('RESET'), ...press('START'), { wait: 50, expect: { KM1: true } }],
  }),
  E({
    id: 'batch-heat',
    keywords: ['batch', 'pemanas', 'tangki', 'suhu', 'analog', 'isi panaskan kuras', 'sequence', 'heater'],
    prompts: { id: ['tangki batch: isi sampai penuh, panaskan sampai 70 derajat (sensor analog), tahan 10 detik, lalu kuras', 'urutan isi panas tahan buang'], en: ['Batch tank: fill, heat to 70 °C (analog sensor), hold 10 s, then drain'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('START', b.L('Mulai batch', 'Start batch'));
      const stop = b.input('STOP', b.L('Batal', 'Abort'));
      const full = b.input('LS_FULL', b.L('Tangki penuh', 'Tank full'), 'switch');
      const empty = b.input('LS_EMPTY', b.L('Tangki kosong', 'Tank empty'), 'switch');
      const raw = b.analog('TEMP_RAW', b.L('Sensor suhu 0–4000 = 0–200 °C', 'Temp sensor 0–4000 = 0–200 °C'), 4000);
      const tc = b.word('TEMP_C', b.L('Suhu °C', 'Temperature °C'));
      const s = ['S_FILL', 'S_HEAT', 'S_HOLD', 'S_DRAIN'].map((n, i) => b.mem(n, [b.L('Isi', 'Fill'), b.L('Panaskan', 'Heat'), b.L('Tahan', 'Hold'), b.L('Kuras', 'Drain')][i]));
      const th = b.timer('T_HOLD', b.L('Waktu tahan', 'Hold time'));
      const vin = b.output('V_IN', b.L('Valve masuk', 'Inlet valve'));
      const heat = b.output('HEATER', b.L('Heater', 'Heater'));
      const vout = b.output('V_OUT', b.L('Valve keluar', 'Outlet valve'));
      b.r([], [MATH('DIV', tc, tag(raw), k(20))], b.L('Skala suhu', 'Scale temperature'), b.L('Raw dibagi 20 menjadi °C.', 'Raw divided by 20 gives °C.'));
      b.r([P(start), ...s.map((x) => NC(x))], [SET(s[0])], b.L('Mulai', 'Start'), b.L('Mulai mengisi bila tidak ada langkah aktif.', 'Start filling when idle.'));
      b.r([NO(s[0]), NO(full)], [SET(s[1]), RST(s[0])], b.L('Isi → panas', 'Fill → heat'), b.L('Penuh, mulai memanaskan.', 'Full, start heating.'));
      b.r([NO(s[1]), CMP(tag(tc), '>=', k(70))], [SET(s[2]), RST(s[1])], b.L('Panas → tahan', 'Heat → hold'), b.L('Suhu 70 °C tercapai, mulai menahan.', '70 °C reached, start holding.'));
      b.r([NO(s[2])], [TON(th, 10000)], b.L('Timer tahan', 'Hold timer'), b.L('Tahan suhu 10 detik.', 'Hold for 10 s.'));
      b.r([NO(s[2]), NO(th)], [SET(s[3]), RST(s[2])], b.L('Tahan → kuras', 'Hold → drain'), b.L('Selesai menahan, kuras tangki.', 'Hold done, drain the tank.'));
      b.r([OR([NO(s[3]), NO(empty)], NO(stop))], s.map((x) => RST(x)), b.L('Selesai / batal', 'Done / abort'), b.L('Kosong atau STOP mengakhiri batch.', 'Empty or STOP ends the batch.'));
      b.r([NO(s[0])], [OUT(vin)], b.L('Valve masuk', 'Inlet'), b.L('Terbuka saat mengisi.', 'Open while filling.'));
      b.r([OR(NO(s[1]), [NO(s[2]), CMP(tag(tc), '<', k(70))])], [OUT(heat)], b.L('Heater', 'Heater'), b.L('Memanaskan sampai 70 °C, dan menjaga suhu saat menahan.', 'Heats to 70 °C and keeps it there while holding.'));
      b.r([NO(s[3])], [OUT(vout)], b.L('Valve keluar', 'Outlet'), b.L('Terbuka saat menguras.', 'Open while draining.'));
      return b.project(b.L('Tangki batch pemanas', 'Heated batch tank'), '', 'batch-heat');
    },
    checks: [...press('START'), { wait: 50, expect: { V_IN: true } }, { do: { LS_FULL: true, TEMP_RAW: 1000 }, wait: 50, expect: { V_IN: false, HEATER: true } }, { do: { TEMP_RAW: 1420 }, wait: 50, expect: { HEATER: false } },
      { wait: 10100, expect: { V_OUT: true } }, { do: { LS_FULL: false, LS_EMPTY: true }, wait: 50, expect: { V_OUT: false } }],
  }),
  E({
    id: 'chaser',
    keywords: ['running led', 'lampu berjalan', 'chaser', 'lampu urut', 'timer', 'running light'],
    prompts: { id: ['4 lampu menyala bergantian berjalan tiap 0,5 detik', 'running light 4 lampu'], en: ['Four running lights, stepping every 0.5 s'] },
    build: (lang) => {
      const b = new B(lang);
      const run = b.input('RUN', b.L('Saklar', 'Switch'), 'switch');
      const ts = [1, 2, 3, 4].map((n) => b.timer(`T${n}`, b.L(`Langkah ${n}`, `Step ${n}`)));
      const ls = [1, 2, 3, 4].map((n) => b.output(`L${n}`, b.L(`Lampu ${n}`, `Lamp ${n}`)));
      b.r([NO(run), NC(ts[3])], [TON(ts[0], 500)], b.L('Langkah 1', 'Step 1'), b.L('Rantai timer: T4 selesai mereset T1 sehingga berulang.', 'Timer chain: T4 done resets T1 so it repeats.'));
      for (let i = 1; i < 4; i++) b.r([NO(ts[i - 1])], [TON(ts[i], 500)], b.L(`Langkah ${i + 1}`, `Step ${i + 1}`), b.L('Timer berikutnya mulai setelah timer sebelumnya selesai.', 'Each timer starts when the previous one is done.'));
      b.r([NO(run), NC(ts[0])], [OUT(ls[0])], b.L('Lampu 1', 'Lamp 1'), b.L('Lampu 1 sebelum T1 selesai.', 'Lamp 1 until T1 is done.'));
      for (let i = 1; i < 4; i++) b.r([NO(ts[i - 1]), NC(ts[i])], [OUT(ls[i])], b.L(`Lampu ${i + 1}`, `Lamp ${i + 1}`), b.L('Menyala di antara dua timer.', 'On between two timers.'));
      return b.project(b.L('Lampu berjalan', 'Running lights'), '', 'chaser');
    },
    checks: [{ do: { RUN: true }, wait: 200, expect: { L1: true, L2: false } }, { wait: 500, expect: { L1: false, L2: true } }, { wait: 500, expect: { L3: true } }, { wait: 500, expect: { L4: true } }],
  }),
  E({
    id: 'car-wash',
    keywords: ['cuci mobil', 'car wash', 'sequence', 'semprot', 'sikat', 'pengering', 'timer'],
    prompts: { id: ['cuci mobil otomatis: semprot 5 detik, sikat 8 detik, bilas 4 detik, kering 6 detik, mulai saat mobil terdeteksi dan tombol start', 'urutan car wash pakai timer'], en: ['Car wash: spray 5 s, brush 8 s, rinse 4 s, dry 6 s, when a car is present and START is pressed'] },
    build: (lang) => {
      const b = new B(lang);
      const car = b.input('CAR', b.L('Sensor mobil di posisi', 'Car in position'), 'switch');
      const start = b.input('START', b.L('Tombol start', 'Start button'));
      const stop = b.input('STOP', b.L('Tombol stop', 'Stop button'));
      const run = b.mem('M_RUN', b.L('Siklus berjalan', 'Cycle running'));
      const t = ['T_SPRAY', 'T_BRUSH', 'T_RINSE', 'T_DRY'].map((n) => b.timer(n, n));
      const secs = [5, 8, 4, 6];
      const o = ['SPRAY', 'BRUSH', 'RINSE', 'DRYER'].map((n, i) => b.output(n, [b.L('Pompa sabun', 'Soap pump'), b.L('Motor sikat', 'Brush motor'), b.L('Pompa bilas', 'Rinse pump'), b.L('Blower pengering', 'Dryer blower')][i]));
      const done = b.output('H_DONE', b.L('Lampu selesai', 'Done lamp'));
      b.r([OR([NO(start), NO(car)], NO(run)), NC(stop), NC(t[3]), NO(car)], [OUT(run)], b.L('Siklus', 'Cycle'), b.L('START dengan mobil di posisi memulai siklus; selesai saat pengering habis, STOP, atau mobil pergi.', 'START with a car in place starts the cycle; it ends after drying, on STOP, or if the car leaves.'));
      b.r([NO(run)], [TON(t[0], secs[0] * 1000)], b.L('Semprot', 'Spray'), b.L('Tahap semprot sabun.', 'Soap spray stage.'));
      for (let i = 1; i < 4; i++) b.r([NO(t[i - 1])], [TON(t[i], secs[i] * 1000)], b.L(`Tahap ${i + 1}`, `Stage ${i + 1}`), b.L('Tahap berikutnya mulai setelah tahap sebelumnya selesai.', 'Each stage starts after the previous one.'));
      b.r([NO(run), NC(t[0])], [OUT(o[0])], 'SPRAY', b.L('Semprot selama tahap 1.', 'Spray during stage 1.'));
      for (let i = 1; i < 4; i++) b.r([NO(t[i - 1]), NC(t[i])], [OUT(o[i])], o[i] === undefined ? '' : ['BRUSH', 'RINSE', 'DRYER'][i - 1], b.L('Aktif selama tahapnya.', 'On during its stage.'));
      b.r([NO(car), NO(t[3])], [OUT(done)], b.L('Selesai', 'Done'), b.L('Lampu selesai menyala sampai mobil keluar.', 'The done lamp stays on until the car leaves.'));
      return b.project(b.L('Cuci mobil', 'Car wash'), '', 'car-wash');
    },
    checks: [{ do: { CAR: true }, wait: 20 }, ...press('START'), { wait: 100, expect: { SPRAY: true } }, { wait: 5000, expect: { SPRAY: false, BRUSH: true } }, { wait: 8000, expect: { RINSE: true } }, { wait: 4000, expect: { DRYER: true } }, { wait: 6100, expect: { DRYER: false } }],
  }),
  E({
    id: 'toggle-motor',
    keywords: ['satu tombol', 'toggle', 'push on push off', 'motor', 'flip flop', 'tombol tunggal'],
    prompts: { id: ['motor nyala dan mati pakai satu tombol yang sama (push on push off)', 'toggle motor satu push button'], en: ['One push button toggles the motor on and off'] },
    build: (lang) => {
      const b = new B(lang);
      const pb = b.input('PB', b.L('Tombol on/off', 'On/off button'));
      const ol = b.input('OL', b.L('Overload, ON saat trip', 'Overload, ON when tripped'), 'switch');
      const pulse = b.mem('M_PULSE', b.L('Pulsa tombol', 'Button pulse'));
      const km = b.output('KM1', b.L('Kontaktor motor', 'Motor contactor'));
      b.r([P(pb)], [OUT(pulse)], b.L('Pulsa', 'Pulse'), b.L('Tepi naik membuat satu pulsa per tekan.', 'The rising edge makes one pulse per press.'));
      b.r([OR([NO(pulse), NC(km)], [NC(pulse), NO(km)]), NC(ol)], [OUT(km)], b.L('Toggle', 'Toggle'), b.L('XOR: setiap pulsa membalik status motor; overload memaksanya mati.', 'XOR: each pulse flips the motor; overload forces it off.'));
      return b.project(b.L('Motor satu tombol', 'One-button motor'), '', 'toggle-motor');
    },
    checks: [...press('PB'), { wait: 50, expect: { KM1: true } }, ...press('PB'), { wait: 50, expect: { KM1: false } }, ...press('PB'), { do: { OL: true }, wait: 50, expect: { KM1: false } }],
  }),
  E({
    id: 'temp-alarm-delay',
    keywords: ['alarm suhu', 'delay alarm', 'tunda alarm', 'analog', 'overheat', 'suhu tinggi'],
    prompts: { id: ['alarm suhu tinggi: bunyi jika suhu di atas 80 derajat selama lebih dari 5 detik, supaya tidak alarm palsu', 'alarm overheat dengan tunda'], en: ['High-temperature alarm only if above 80 °C for more than 5 s, to avoid false alarms'] },
    build: (lang) => {
      const b = new B(lang);
      const raw = b.analog('TEMP_RAW', b.L('Sensor suhu 0–4000 = 0–200 °C', 'Temp sensor 0–4000 = 0–200 °C'), 4000);
      const tc = b.word('TEMP_C', b.L('Suhu °C', 'Temperature °C'));
      const t = b.timer('T_ALARM', b.L('Tunda alarm', 'Alarm delay'));
      const al = b.output('H_ALARM', b.L('Alarm suhu tinggi', 'High temperature alarm'));
      b.r([], [MATH('DIV', tc, tag(raw), k(20))], b.L('Skala', 'Scale'), b.L('Raw / 20 = °C.', 'Raw / 20 = °C.'));
      b.r([CMP(tag(tc), '>', k(80))], [TON(t, 5000)], b.L('Tunda', 'Delay'), b.L('Timer hanya berjalan selama suhu di atas 80 °C; turun sebentar saja sudah mereset.', 'The timer only runs while above 80 °C; a brief drop resets it.'));
      b.r([NO(t)], [OUT(al)], b.L('Alarm', 'Alarm'), b.L('Alarm setelah 5 detik terus-menerus di atas batas.', 'Alarm after 5 s continuously above the limit.'));
      return b.project(b.L('Alarm suhu tertunda', 'Delayed temperature alarm'), '', 'temp-alarm-delay');
    },
    checks: [{ do: { TEMP_RAW: 1700 }, wait: 4000, expect: { H_ALARM: false } }, { do: { TEMP_RAW: 1500 }, wait: 100 }, { do: { TEMP_RAW: 1700 }, wait: 4000, expect: { H_ALARM: false }, why: 'dip reset the delay' }, { wait: 1200, expect: { H_ALARM: true } }],
  }),
  E({
    id: 'fan-heater',
    keywords: ['heater kipas', 'interlock kipas', 'pemanas ruangan', 'feedback', 'pendinginan', 'cooling'],
    prompts: { id: ['heater hanya boleh nyala jika kipas sudah jalan (feedback), kipas tetap jalan 30 detik setelah heater mati untuk pendinginan', 'interlock heater dan blower'], en: ['Heater only with fan running (feedback); fan keeps running 30 s after the heater stops to cool down'] },
    build: (lang) => {
      const b = new B(lang);
      const sw = b.input('HEAT_SW', b.L('Saklar pemanas', 'Heat switch'), 'switch');
      const fb = b.input('FAN_FB', b.L('Feedback kipas jalan (aliran udara)', 'Fan running feedback (airflow)'), 'switch');
      const ot = b.input('OVERTEMP', b.L('Thermostat pengaman, ON saat terlalu panas', 'Safety thermostat, ON when too hot'), 'switch');
      const t = b.timer('T_COOL', b.L('Pendinginan', 'Cool-down'));
      const fan = b.output('FAN', b.L('Kontaktor kipas', 'Fan contactor'));
      const heater = b.output('HEATER', b.L('Kontaktor heater', 'Heater contactor'));
      b.r([OR(NO(sw), [NO(fan), NC(t)])], [OUT(fan)], b.L('Kipas', 'Fan'), b.L('Kipas jalan dengan saklar dan tetap jalan sampai pendinginan selesai.', 'The fan runs with the switch and keeps running until cool-down ends.'));
      b.r([NC(sw), NO(fan)], [TON(t, 30000)], b.L('Pendinginan', 'Cool-down'), b.L('30 detik pendinginan setelah saklar OFF.', '30 s cool-down after switch-off.'));
      b.r([NO(sw), NO(fb), NC(ot)], [OUT(heater)], b.L('Heater', 'Heater'), b.L('Heater hanya jalan jika ada aliran udara dan thermostat pengaman normal.', 'The heater runs only with airflow and a healthy safety thermostat.'));
      return b.project(b.L('Heater dengan kipas', 'Heater with fan'), '', 'fan-heater');
    },
    checks: [{ do: { HEAT_SW: true }, wait: 50, expect: { FAN: true, HEATER: false } }, { do: { FAN_FB: true }, wait: 50, expect: { HEATER: true } }, { do: { HEAT_SW: false }, wait: 50, expect: { HEATER: false, FAN: true } }, { wait: 30100, expect: { FAN: false } }],
  }),
  E({
    id: 'dol-2-station',
    keywords: ['dua lokasi', 'two station', 'start stop dua tempat', 'remote', 'lokal', 'motor'],
    prompts: { id: ['motor bisa di-start dan di-stop dari dua tempat (panel lokal dan ruang kontrol)', 'start stop motor 2 lokasi'], en: ['Motor start/stop from two places (local panel and control room)'] },
    build: (lang) => {
      const b = new B(lang);
      const s1 = b.input('START_LOCAL', b.L('Start lokal', 'Local start'));
      const s2 = b.input('START_REMOTE', b.L('Start ruang kontrol', 'Control room start'));
      const p1 = b.input('STOP_LOCAL', b.L('Stop lokal', 'Local stop'));
      const p2 = b.input('STOP_REMOTE', b.L('Stop ruang kontrol', 'Control room stop'));
      const ol = b.input('OL', b.L('Overload, ON saat trip', 'Overload, ON when tripped'), 'switch');
      const km = b.output('KM1', b.L('Kontaktor motor', 'Motor contactor'));
      b.r([OR(NO(s1), NO(s2), NO(km)), NC(p1), NC(p2), NC(ol)], [OUT(km)], b.L('Motor', 'Motor'), b.L('Tombol start dipasang paralel (salah satu cukup), tombol stop seri (salah satu menghentikan).', 'Start buttons in parallel (either starts), stop buttons in series (either stops).'));
      return b.project(b.L('Motor dua lokasi', 'Two-station motor'), '', 'dol-2-station');
    },
    checks: [...press('START_REMOTE'), { wait: 50, expect: { KM1: true } }, ...press('STOP_LOCAL'), { wait: 50, expect: { KM1: false } }, ...press('START_LOCAL'), ...press('STOP_REMOTE'), { wait: 50, expect: { KM1: false } }],
  }),
  E({
    id: 'two-pump-assist',
    keywords: ['dua pompa', 'pompa bantu', 'assist pump', 'level', 'tangki', 'sumur', 'drainase'],
    prompts: { id: ['bak penampung: pompa 1 buang air saat level tinggi sampai rendah, pompa 2 ikut membantu jika level sangat tinggi', 'drainase dua pompa dengan 3 pelampung'], en: ['Sump: pump 1 empties from high to low; pump 2 assists at high-high level'] },
    build: (lang) => {
      const b = new B(lang);
      const low = b.input('LS_LOW', b.L('Pelampung rendah, ON saat air di atasnya', 'Low float, ON when water is above it'), 'switch');
      const high = b.input('LS_HIGH', b.L('Pelampung tinggi', 'High float'), 'switch');
      const hh = b.input('LS_HH', b.L('Pelampung sangat tinggi', 'High-high float'), 'switch');
      const p1 = b.output('PUMP1', b.L('Pompa utama', 'Duty pump'));
      const p2 = b.output('PUMP2', b.L('Pompa bantu', 'Assist pump'));
      const al = b.output('H_HH', b.L('Alarm level sangat tinggi', 'High-high alarm'));
      b.r([OR(NO(high), NO(p1)), NO(low)], [OUT(p1)], b.L('Pompa utama', 'Duty pump'), b.L('Mulai saat level tinggi, berhenti saat air di bawah pelampung rendah.', 'Starts at high level, stops below the low float.'));
      b.r([OR(NO(hh), NO(p2)), NO(low)], [OUT(p2)], b.L('Pompa bantu', 'Assist pump'), b.L('Ikut membantu dari level sangat tinggi sampai rendah.', 'Joins from high-high down to low.'));
      b.r([NO(hh)], [OUT(al)], b.L('Alarm', 'Alarm'), b.L('Alarm saat level sangat tinggi.', 'Alarm at high-high level.'));
      return b.project(b.L('Dua pompa bak penampung', 'Two-pump sump'), '', 'two-pump-assist');
    },
    checks: [{ do: { LS_LOW: true, LS_HIGH: true }, wait: 50, expect: { PUMP1: true, PUMP2: false } }, { do: { LS_HH: true }, wait: 50, expect: { PUMP2: true, H_HH: true } }, { do: { LS_HH: false, LS_HIGH: false }, wait: 50, expect: { PUMP1: true, PUMP2: true } }, { do: { LS_LOW: false }, wait: 50, expect: { PUMP1: false, PUMP2: false } }],
  }),
];
