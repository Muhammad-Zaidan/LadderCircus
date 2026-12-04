import { B, CMP, CTU, MATH, NC, NO, OR, OUT, P, RST, SET, TON, k, tag } from '../../templates/dsl';
import { press, type DatasetEntry } from './types';

/* Programs based on open-source projects and benchmark tasks with permissive licenses.
   Each was reviewed; where the original had a defect it was corrected and the change is noted in `origin.note`.
   Prompts are our own wording. Behaviour checks are ours, derived from the source's description or tests. */

const BASIL = { project: 'openplc-ladder-logic-exercises', url: 'https://github.com/Basil-Saad/openplc-ladder-logic-exercises', license: 'MIT', copyright: 'Copyright (c) 2026 Basil Saad Alqahtani' };
const OIP = { project: 'Open-Industry-Project (examples)', url: 'https://github.com/Open-Industry-Project/Open-Industry-Project', license: 'MIT', copyright: 'Copyright (c) 2024-present, Automation Industries' };
const A4P = { project: 'Agents4PLC benchmark', url: 'https://github.com/Luoji-zju/Agents4PLC_release', license: 'Apache-2.0', note: 'Task description adapted; ladder solution written for this dataset.' };

const I = (e: Omit<DatasetEntry, 'source'>): DatasetEntry => ({ ...e, source: 'imported' });

export const IMPORTED: DatasetEntry[] = [
  I({
    id: 'osc-and-interlock', origin: { ...BASIL, note: 'Exercise 01 (logic taken from the compiled program; the repository ladder file holds a copy of exercise 02).' },
    keywords: ['and', 'seri', 'interlock', 'dua saklar', 'safety', 'lampu'],
    prompts: { id: ['lampu hijau hanya menyala jika saklar A dan saklar B dua-duanya ON', 'logika AND dua saklar pengaman'], en: ['Green lamp only when both safety switches A and B are on (series AND)'] },
    build: (lang) => {
      const b = new B(lang);
      const a = b.input('Switch_A', b.L('Saklar pengaman A', 'Safety switch A'), 'switch');
      const c = b.input('Switch_B', b.L('Saklar pengaman B', 'Safety switch B'), 'switch');
      const lamp = b.output('Green_Lamp', b.L('Lampu siap', 'Ready lamp'));
      b.r([NO(a), NO(c)], [OUT(lamp)], b.L('Interlock AND', 'AND interlock'), b.L('Dua kontak seri: lampu menyala hanya jika kedua saklar ON.', 'Two contacts in series: the lamp is on only when both switches are on.'));
      return b.project(b.L('Interlock AND', 'AND interlock'), '', 'osc-and-interlock');
    },
    checks: [{ do: { Switch_A: true }, wait: 20, expect: { Green_Lamp: false } }, { do: { Switch_B: true }, wait: 20, expect: { Green_Lamp: true } }, { do: { Switch_A: false }, wait: 20, expect: { Green_Lamp: false } }],
  }),
  I({
    id: 'osc-or-remote', origin: { ...BASIL, note: 'Exercise 02.' },
    keywords: ['or', 'paralel', 'remote', 'lokal', 'dua tombol', 'motor'],
    prompts: { id: ['motor jalan selama tombol remote atau tombol lokal ditekan (logika OR)', 'dua tombol paralel untuk satu motor'], en: ['Motor runs while either the remote or the local button is held (OR logic)'] },
    build: (lang) => {
      const b = new B(lang);
      const r = b.input('Remote_Start', b.L('Tombol remote', 'Remote button'));
      const l = b.input('Local_Start', b.L('Tombol lokal', 'Local button'));
      const m = b.output('Motor_1', b.L('Motor', 'Motor'));
      b.r([OR(NO(r), NO(l))], [OUT(m)], b.L('OR', 'OR'), b.L('Dua kontak paralel: salah satu tombol cukup untuk menjalankan motor.', 'Two parallel contacts: either button runs the motor.'));
      return b.project(b.L('Logika OR', 'OR logic'), '', 'osc-or-remote');
    },
    checks: [{ do: { Remote_Start: true }, wait: 20, expect: { Motor_1: true } }, { do: { Remote_Start: false, Local_Start: true }, wait: 20, expect: { Motor_1: true } }, { do: { Local_Start: false }, wait: 20, expect: { Motor_1: false } }],
  }),
  I({
    id: 'osc-latch', origin: { ...BASIL, note: 'Exercise 03.' },
    keywords: ['latch', 'seal in', 'pengunci', 'start stop', 'self holding'],
    prompts: { id: ['rangkaian seal-in: tombol start mengaktifkan sistem, tombol stop mematikannya', 'latching start stop sederhana'], en: ['Seal-in circuit: Start turns the system on, Stop turns it off'] },
    build: (lang) => {
      const b = new B(lang);
      const s = b.input('Start_Btn', b.L('Tombol start', 'Start button'));
      const st = b.input('Stop_Btn', b.L('Tombol stop', 'Stop button'));
      const a = b.output('System_Active', b.L('Sistem aktif', 'System active'));
      b.r([NC(st), OR(NO(s), NO(a))], [OUT(a)], b.L('Seal-in', 'Seal-in'), b.L('Kontak System_Active paralel dengan Start menjaga sistem tetap aktif; Stop (NC) memutusnya.', 'The System_Active contact in parallel with Start keeps it on; Stop (NC) breaks it.'));
      return b.project(b.L('Seal-in', 'Seal-in'), '', 'osc-latch');
    },
    checks: [...press('Start_Btn'), { wait: 20, expect: { System_Active: true } }, ...press('Stop_Btn'), { wait: 20, expect: { System_Active: false } }],
  }),
  I({
    id: 'osc-ton-ready', origin: { ...BASIL, note: 'Exercise 04.' },
    keywords: ['ton', 'timer', 'tunda', 'mesin siap', 'delay start', 'power on'],
    prompts: { id: ['lampu mesin siap menyala 5 detik setelah power ON', 'tunda start mesin 5 detik'], en: ['Machine-ready signal 5 s after power on'] },
    build: (lang) => {
      const b = new B(lang);
      const p = b.input('Power_On', b.L('Saklar power', 'Power switch'), 'switch');
      const t = b.timer('TON0', b.L('Tunda siap', 'Ready delay'));
      const r = b.output('Machine_Ready', b.L('Mesin siap', 'Machine ready'));
      b.r([NO(p)], [TON(t, 5000)], b.L('Tunda', 'Delay'), b.L('Timer on-delay 5 detik selama power ON.', '5 s on-delay while power is on.'));
      b.r([NO(t)], [OUT(r)], b.L('Siap', 'Ready'), b.L('Mesin siap setelah timer selesai.', 'Machine ready once the timer is done.'));
      return b.project(b.L('Tunda start', 'Delayed start'), '', 'osc-ton-ready');
    },
    checks: [{ do: { Power_On: true }, wait: 4900, expect: { Machine_Ready: false } }, { wait: 200, expect: { Machine_Ready: true } }, { do: { Power_On: false }, wait: 20, expect: { Machine_Ready: false } }],
  }),
  I({
    id: 'osc-ctu-box', origin: { ...BASIL, note: 'Exercise 05.' },
    keywords: ['ctu', 'counter', 'hitung', 'kotak', 'box', 'conveyor', 'alarm penuh'],
    prompts: { id: ['hitung kotak di conveyor, alarm penuh setelah 10 kotak, saklar reset mengosongkan hitungan', 'counter CTU 10 dengan reset'], en: ['Count boxes; full alarm after 10, reset switch clears the count'] },
    build: (lang) => {
      const b = new B(lang);
      const s = b.input('Sensor_Input', b.L('Sensor kotak', 'Box sensor'), 'sensor');
      const r = b.input('Reset_Switch', b.L('Saklar reset', 'Reset switch'), 'switch');
      const c = b.counter('CTU0', b.L('Hitungan kotak', 'Box count'));
      const a = b.output('Full_Box_Alarm', b.L('Alarm penuh', 'Full alarm'));
      b.r([NO(s)], [CTU(c, 10, r)], b.L('Hitung', 'Count'), b.L('Setiap kotak menambah satu; Reset_Switch mengosongkan.', 'Each box adds one; Reset_Switch clears it.'));
      b.r([NO(c)], [OUT(a)], b.L('Penuh', 'Full'), b.L('Alarm setelah 10 kotak.', 'Alarm after 10 boxes.'));
      return b.project(b.L('Penghitung kotak', 'Box counter'), '', 'osc-ctu-box');
    },
    checks: [...Array.from({ length: 9 }, () => press('Sensor_Input')).flat(), { wait: 20, expect: { Full_Box_Alarm: false } }, ...press('Sensor_Input'), { wait: 20, expect: { Full_Box_Alarm: true } }, { do: { Reset_Switch: true }, wait: 20, expect: { Full_Box_Alarm: false } }],
  }),
  I({
    id: 'osc-toggle-light', origin: { ...BASIL, note: 'Exercise 06, corrected: the original sets and resets the light from the same edge in one scan, so it cannot toggle reliably. Rewritten as a pulse + XOR toggle.' },
    keywords: ['toggle', 'r_trig', 'tepi naik', 'satu tombol', 'lampu', 'push on push off'],
    prompts: { id: ['satu tombol untuk menyalakan dan mematikan lampu bergantian (toggle dengan tepi naik)', 'toggle lampu pakai R_TRIG'], en: ['One button toggles the light on and off (rising-edge toggle)'] },
    build: (lang) => {
      const b = new B(lang);
      const btn = b.input('Button_Input', b.L('Tombol', 'Button'));
      const pulse = b.mem('M_PULSE', b.L('Pulsa tepi naik', 'Rising-edge pulse'));
      const light = b.output('Light', b.L('Lampu', 'Light'));
      b.r([P(btn)], [OUT(pulse)], b.L('Pulsa', 'Pulse'), b.L('Satu pulsa per tekan.', 'One pulse per press.'));
      b.r([OR([NO(pulse), NC(light)], [NC(pulse), NO(light)])], [OUT(light)], b.L('Toggle', 'Toggle'), b.L('XOR: pulsa membalik status lampu. Set dan reset dari tepi yang sama di satu scan tidak bisa dipakai untuk toggle.', 'XOR: the pulse flips the light. Setting and resetting from the same edge in one scan cannot toggle.'));
      return b.project(b.L('Toggle lampu', 'Light toggle'), '', 'osc-toggle-light');
    },
    checks: [...press('Button_Input'), { wait: 20, expect: { Light: true } }, ...press('Button_Input'), { wait: 20, expect: { Light: false } }, ...press('Button_Input'), { wait: 20, expect: { Light: true } }],
  }),
  I({
    id: 'osc-master-stop', origin: { ...BASIL, note: 'Exercise 07.' },
    keywords: ['master stop', 'master control', 'tiga saklar', 'lampu', 'nc', 'safety'],
    prompts: { id: ['lampu bisa dinyalakan dari tiga saklar mana saja, tapi master stop selalu mematikannya', 'master control switch dengan NC'], en: ['Lamp from any of three switches, always blocked by a master stop'] },
    build: (lang) => {
      const b = new B(lang);
      const sw = [1, 2, 3].map((n) => b.input(`SW${n}`, b.L(`Saklar ${n}`, `Switch ${n}`), 'switch'));
      const ms = b.input('Master_Stop', b.L('Master stop, ON saat ditekan', 'Master stop, ON when pressed'), 'switch');
      const lamp = b.output('Lamp', b.L('Lampu', 'Lamp'));
      b.r([NC(ms), OR(...sw.map((x) => NO(x)))], [OUT(lamp)], b.L('Master', 'Master'), b.L('Master stop NC di depan memutus semua cabang.', 'The NC master stop in front cuts every branch.'));
      return b.project(b.L('Master stop', 'Master stop'), '', 'osc-master-stop');
    },
    checks: [{ do: { SW2: true }, wait: 20, expect: { Lamp: true } }, { do: { Master_Stop: true }, wait: 20, expect: { Lamp: false } }, { do: { Master_Stop: false, SW2: false, SW3: true }, wait: 20, expect: { Lamp: true } }],
  }),
  I({
    id: 'osc-blink-modes', origin: { ...BASIL, note: 'Exercise 08, rewritten: the original changes a timer preset at run time (MOVE of a TIME), which compact PLCs do not all support. Rewritten with a fast and a slow oscillator selected by a mode bit.' },
    keywords: ['kedip', 'blink', 'mode cepat', 'mode lambat', 'dua kecepatan', 'led', 'timer'],
    prompts: { id: ['LED berkedip cepat 1 detik atau lambat 5 detik, dipilih dengan tombol mode cepat dan mode lambat', 'blink dua kecepatan'], en: ['LED blinks fast (1 s) or slow (5 s), chosen with fast/slow buttons'] },
    build: (lang) => {
      const b = new B(lang);
      const fast = b.input('Fast_Mode_Button', b.L('Tombol mode cepat', 'Fast mode button'));
      const slow = b.input('Slow_Mode_Button', b.L('Tombol mode lambat', 'Slow mode button'));
      const m = b.mem('M_SLOW', b.L('Mode lambat dipilih', 'Slow mode selected'));
      const tfa = b.timer('T_FAST_ON', 'T_FAST_ON'), tfb = b.timer('T_FAST_OFF', 'T_FAST_OFF');
      const tsa = b.timer('T_SLOW_ON', 'T_SLOW_ON'), tsb = b.timer('T_SLOW_OFF', 'T_SLOW_OFF');
      const led = b.output('LED', 'LED');
      b.r([NO(slow)], [SET(m)], b.L('Pilih lambat', 'Select slow'), b.L('Tombol lambat memilih mode lambat.', 'The slow button selects slow mode.'));
      b.r([NO(fast)], [RST(m)], b.L('Pilih cepat', 'Select fast'), b.L('Tombol cepat kembali ke mode cepat.', 'The fast button returns to fast mode.'));
      b.r([NC(tfb)], [TON(tfa, 1000)], b.L('Osilator cepat 1', 'Fast oscillator 1'), b.L('Pasangan timer 1 detik.', '1 s timer pair.'));
      b.r([NO(tfa)], [TON(tfb, 1000)], b.L('Osilator cepat 2', 'Fast oscillator 2'), b.L('Fase mati cepat.', 'Fast off phase.'));
      b.r([NC(tsb)], [TON(tsa, 5000)], b.L('Osilator lambat 1', 'Slow oscillator 1'), b.L('Pasangan timer 5 detik.', '5 s timer pair.'));
      b.r([NO(tsa)], [TON(tsb, 5000)], b.L('Osilator lambat 2', 'Slow oscillator 2'), b.L('Fase mati lambat.', 'Slow off phase.'));
      b.r([OR([NC(m), NC(tfa)], [NO(m), NC(tsa)])], [OUT(led)], 'LED', b.L('LED mengikuti osilator sesuai mode.', 'The LED follows the oscillator of the selected mode.'));
      return b.project(b.L('Kedip dua kecepatan', 'Two-speed blink'), '', 'osc-blink-modes');
    },
    checks: [{ wait: 500, expect: { LED: true } }, { wait: 1000, expect: { LED: false } }, ...press('Slow_Mode_Button'), { wait: 6000, expect: { LED: false } }, { wait: 5000, expect: { LED: true } }],
  }),
  I({
    id: 'osc-seq-two-motors', origin: { ...BASIL, note: 'Exercise 09, corrected: the original latch had no way to stop; a Stop_Sequence button was added.' },
    keywords: ['sequential', 'dua motor', 'berurutan', 'timer', 'delay', 'start sequence'],
    prompts: { id: ['motor 2 hidup 10 detik setelah motor 1, dengan tombol start dan stop urutan', 'start dua motor berurutan pakai timer'], en: ['Motor 2 starts 10 s after motor 1, with start and stop buttons'] },
    build: (lang) => {
      const b = new B(lang);
      const st = b.input('Start_Sequence', b.L('Mulai urutan', 'Start sequence'));
      const sp = b.input('Stop_Sequence', b.L('Hentikan urutan', 'Stop sequence'));
      const m1 = b.output('Motor_1', b.L('Motor 1', 'Motor 1'));
      const m2 = b.output('Motor_2', b.L('Motor 2', 'Motor 2'));
      const t = b.timer('TON0', b.L('Tunda motor 2', 'Motor 2 delay'));
      b.r([OR(NO(st), NO(m1)), NC(sp)], [OUT(m1), TON(t, 10000)], b.L('Motor 1', 'Motor 1'), b.L('Motor 1 mengunci dirinya; timer menghitung 10 detik untuk motor 2.', 'Motor 1 latches; the timer counts 10 s for motor 2.'));
      b.r([NO(m1), NO(t)], [OUT(m2)], b.L('Motor 2', 'Motor 2'), b.L('Motor 2 hidup setelah tunda, hanya selama motor 1 jalan.', 'Motor 2 starts after the delay, only while motor 1 runs.'));
      return b.project(b.L('Dua motor berurutan', 'Two motors in sequence'), '', 'osc-seq-two-motors');
    },
    checks: [...press('Start_Sequence'), { wait: 9800, expect: { Motor_1: true, Motor_2: false } }, { wait: 300, expect: { Motor_2: true } }, ...press('Stop_Sequence'), { wait: 20, expect: { Motor_1: false, Motor_2: false } }],
  }),
  I({
    id: 'osc-bin-count', origin: { ...BASIL, note: 'Exercise 10, corrected: the original drives the lamp from the GT block ENO (which only means the block ran), so the lamp was always on. The lamp now follows the comparison result. A reset button was added.' },
    keywords: ['compare', 'gt', 'lebih dari', 'hitung', 'inventory', 'bin penuh', 'add'],
    prompts: { id: ['hitung part yang lewat sensor dengan ADD, lampu bin penuh menyala jika hitungan lebih dari 50, ada tombol reset', 'monitoring inventori pakai compare GT'], en: ['Count parts with ADD; bin-full lamp when the count is above 50; reset button'] },
    build: (lang) => {
      const b = new B(lang);
      const s = b.input('Part_Sensor', b.L('Sensor part', 'Part sensor'), 'sensor');
      const r = b.input('Reset_Count', b.L('Reset hitungan', 'Reset count'));
      const c = b.word('Current_Count', b.L('Jumlah part', 'Part count'));
      const lamp = b.output('Bin_Full_Light', b.L('Lampu bin penuh', 'Bin full lamp'));
      b.r([P(s)], [MATH('INC', c, tag(c))], b.L('Hitung', 'Count'), b.L('Tepi naik sensor menambah hitungan satu.', 'The sensor rising edge adds one.'));
      b.r([NO(r)], [MATH('MOV', c, k(0))], b.L('Reset', 'Reset'), b.L('Reset mengisi nol.', 'Reset loads zero.'));
      b.r([CMP(tag(c), '>', k(50))], [OUT(lamp)], b.L('Bin penuh', 'Bin full'), b.L('Lampu mengikuti hasil perbandingan (pin OUT), bukan ENO.', 'The lamp follows the comparison result (OUT pin), not ENO.'));
      return b.project(b.L('Monitoring bin', 'Bin monitoring'), '', 'osc-bin-count');
    },
    checks: [...Array.from({ length: 50 }, () => press('Part_Sensor')).flat(), { wait: 20, expect: { Bin_Full_Light: false, Current_Count: 50 } }, ...press('Part_Sensor'), { wait: 20, expect: { Bin_Full_Light: true } }, ...press('Reset_Count'), { wait: 20, expect: { Bin_Full_Light: false, Current_Count: 0 } }],
  }),
  I({
    id: 'oip-motor-feedback', origin: { ...OIP, note: 'start-stop-motor example, translated from Structured Text to ladder; checks follow its tests.' },
    keywords: ['feedback', 'running', 'motor fault', 'monitoring', 'start stop', 'reset', 'io fault', 'komunikasi'],
    prompts: { id: ['motor start stop dengan pemantauan feedback: jika motor tidak melapor running dalam 0,5 detik atau I/O putus, fault terkunci sampai reset', 'deteksi motor tidak jalan pakai sinyal feedback'], en: ['Start/stop motor with feedback monitoring: no Running feedback within 0.5 s or an I/O fault latches a fault until Reset'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('Start', b.L('Tombol start', 'Start button'));
      const stop = b.input('Stop', b.L('Tombol stop', 'Stop button'));
      const reset = b.input('Reset', b.L('Reset fault', 'Fault reset'));
      const running = b.input('Running', b.L('Feedback motor berputar', 'Motor running feedback'), 'switch');
      const io = b.input('IoFault', b.L('Komunikasi I/O putus', 'I/O connection lost'), 'switch');
      const t = b.timer('NoFeedback', b.L('Tunggu feedback', 'Feedback timeout'));
      const run = b.output('Run', b.L('Perintah jalan motor', 'Motor run command'));
      const fault = b.output('MotorFault', b.L('Fault motor', 'Motor fault'));
      b.r([NO(run), NC(running)], [TON(t, 500)], b.L('Pantau feedback', 'Watch feedback'), b.L('Timer berjalan jika motor diperintah jalan tapi belum melapor running.', 'Runs while the motor is commanded but does not report running.'));
      b.r([NO(reset)], [RST(fault)], 'Reset', b.L('Reset dievaluasi sebelum kondisi fault, jadi tidak bisa menghapus fault yang masih ada.', 'Reset comes before the fault conditions, so it cannot clear a fault that is still present.'));
      b.r([OR(NO(t), NO(io))], [SET(fault)], b.L('Fault', 'Fault'), b.L('Feedback hilang atau I/O putus mengunci fault.', 'Missing feedback or lost I/O latches the fault.'));
      b.r([OR(NO(run), NO(start)), NC(stop), NC(fault)], [OUT(run)], b.L('Seal-in', 'Seal-in'), b.L('Start/stop seal-in; fault memutus motor dan motor tidak jalan sendiri setelah reset.', 'Start/stop seal-in; a fault drops the motor and it never restarts by itself after reset.'));
      return b.project(b.L('Motor dengan feedback', 'Motor with feedback'), '', 'oip-motor-feedback');
    },
    checks: [...press('Start'), { do: { Running: true }, wait: 300, expect: { Run: true, MotorFault: false } }, { do: { Running: false }, wait: 600, expect: { MotorFault: true, Run: false }, why: 'feedback lost' },
      ...press('Reset'), { wait: 50, expect: { MotorFault: false, Run: false }, why: 'no restart after reset' }, ...press('Start'), { do: { Running: true, IoFault: true }, wait: 50, expect: { MotorFault: true, Run: false }, why: 'comms loss' }, ...press('Reset'), { wait: 50, expect: { MotorFault: true }, why: 'reset cannot clear a present fault' }],
  }),
  I({
    id: 'oip-jam-detect', origin: { ...OIP, note: 'jam-detect example, translated from Structured Text to ladder; checks follow its tests.' },
    keywords: ['macet', 'jam', 'conveyor', 'photo eye', 'sensor', 'alarm', 'infeed'],
    prompts: { id: ['deteksi conveyor macet: jika sensor terhalang lebih dari 2 detik saat belt jalan, alarm terkunci, belt dan infeed berhenti sampai reset', 'jam detection conveyor pakai photo eye'], en: ['Conveyor jam detection: eye blocked over 2 s while running latches an alarm and stops belt and infeed until Reset'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('Start', b.L('Tombol start', 'Start button'));
      const stop = b.input('Stop', b.L('Tombol stop', 'Stop button'));
      const reset = b.input('Reset', b.L('Reset alarm', 'Alarm reset'));
      const eye = b.input('Eye', b.L('Photo eye terhalang', 'Photo eye blocked'), 'switch');
      const t = b.timer('Blocked', b.L('Lama terhalang', 'Blocked time'));
      const belt = b.output('BeltRun', b.L('Motor belt', 'Belt motor'));
      const infeed = b.output('Infeed', b.L('Infeed', 'Infeed'));
      const jam = b.output('JamAlarm', b.L('Alarm macet', 'Jam alarm'));
      b.r([NO(eye), NO(belt)], [TON(t, 2000)], b.L('Pantau sensor', 'Watch eye'), b.L('Hanya menghitung saat belt jalan: kotak diam di belt yang berhenti bukan macet.', 'Counts only while the belt runs: a box standing on a stopped belt is not a jam.'));
      b.r([NO(reset)], [RST(jam)], 'Reset', b.L('Reset menghapus alarm.', 'Reset clears the alarm.'));
      b.r([NO(t)], [SET(jam)], b.L('Macet', 'Jam'), b.L('Terhalang 2 detik saat jalan berarti macet; alarm terkunci.', 'Blocked for 2 s while running means a jam; the alarm latches.'));
      b.r([OR(NO(belt), NO(start)), NC(stop), NC(jam)], [OUT(belt), OUT(infeed)], b.L('Belt dan infeed', 'Belt and infeed'), b.L('Seal-in; alarm macet menghentikan belt dan infeed supaya kotak tidak menumpuk.', 'Seal-in; the jam alarm stops belt and infeed so boxes do not pile up.'));
      return b.project(b.L('Deteksi macet', 'Jam detection'), '', 'oip-jam-detect');
    },
    checks: [...press('Start'), { do: { Eye: true }, wait: 600, expect: { JamAlarm: false, BeltRun: true } }, { do: { Eye: false }, wait: 500 }, { do: { Eye: true }, wait: 2200, expect: { JamAlarm: true, BeltRun: false, Infeed: false } },
      ...press('Reset'), ...press('Start'), { wait: 2300, expect: { JamAlarm: true }, why: 're-trips while still jammed' }, { do: { Eye: false }, wait: 50 }, ...press('Reset'), ...press('Start'), { wait: 3000, expect: { BeltRun: true, JamAlarm: false } }],
  }),
  I({
    id: 'a4p-bottle-stages', origin: { ...A4P, note: 'Task 221_BottleProcessing. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['botol', 'tahap', 'konfirmasi', 'cleaning', 'capping', 'packing', 'sequence', 'state'],
    prompts: { id: ['proses botol 5 tahap: cuci, isi, tutup, kemas, selesai; tiap tahap pindah setelah tombol konfirmasi', 'sequence pemrosesan botol dengan tombol konfirmasi tiap tahap'], en: ['Five-stage bottle process (clean, fill, cap, pack, done), each stage advancing on its confirm button'] },
    build: (lang) => {
      const b = new B(lang);
      const bottle = b.input('bottleSensor', b.L('Sensor botol', 'Bottle sensor'), 'sensor');
      const btn = ['cleaningConfirmButton', 'fillingConfirmButton', 'cappingConfirmButton', 'packingConfirmButton', 'finishedButton'].map((n) => b.input(n, n));
      const s = ['S_CLEAN', 'S_FILL', 'S_CAP', 'S_PACK', 'S_DONE'].map((n) => b.mem(n, n));
      const out = ['Pump_Motor', 'Filling_Valve', 'Capping_Machine', 'Packing_Machine', 'Completion_Light'].map((n) => b.output(n, n));
      b.r([NO(bottle), ...s.map((x) => NC(x))], [SET(s[0])], b.L('Mulai', 'Start'), b.L('Botol terdeteksi saat menunggu: mulai mencuci.', 'A bottle while waiting starts cleaning.'));
      for (let i = 0; i < 4; i++) b.r([NO(s[i]), NO(btn[i])], [SET(s[i + 1]), RST(s[i])], b.L(`Tahap ${i + 1} → ${i + 2}`, `Stage ${i + 1} → ${i + 2}`), b.L('Tombol konfirmasi tahap ini memindahkan ke tahap berikutnya.', "This stage's confirm button moves to the next stage."));
      b.r([NO(s[4]), NO(btn[4])], [RST(s[4])], b.L('Selesai', 'Finished'), b.L('Tombol selesai kembali ke menunggu.', 'The finished button returns to waiting.'));
      for (let i = 0; i < 5; i++) b.r([NO(s[i])], [OUT(out[i])], out[i] === undefined ? '' : ['Pump_Motor', 'Filling_Valve', 'Capping_Machine', 'Packing_Machine', 'Completion_Light'][i], b.L('Output aktif selama tahapnya.', 'Output on during its stage.'));
      return b.project(b.L('Proses botol 5 tahap', 'Five-stage bottle process'), '', 'a4p-bottle-stages');
    },
    checks: [{ do: { bottleSensor: true }, wait: 20, expect: { Pump_Motor: true } }, { do: { bottleSensor: false }, wait: 20 }, ...press('fillingConfirmButton'), { wait: 20, expect: { Pump_Motor: true }, why: 'wrong button ignored' },
      ...press('cleaningConfirmButton'), { wait: 20, expect: { Pump_Motor: false, Filling_Valve: true } }, ...press('fillingConfirmButton'), ...press('cappingConfirmButton'), ...press('packingConfirmButton'), { wait: 20, expect: { Completion_Light: true, Packing_Machine: false } }, ...press('finishedButton'), { wait: 20, expect: { Completion_Light: false } }],
  }),
  I({
    id: 'a4p-light-sequence', origin: { ...A4P, note: 'Task 238_TrafficLightControl. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['urutan lampu', 'tombol', 'state', 'sequence', 'merah kuning hijau', 'tepi naik'],
    prompts: { id: ['setiap tombol ditekan lampu pindah urutan: hijau, merah, kuning, semua nyala, semua mati, lalu kembali hijau', 'state machine lampu dengan satu tombol'], en: ['Each button press steps the lights: green, red, yellow, all on, all off, then green again'] },
    build: (lang) => {
      const b = new B(lang);
      const btn = b.input('controlButton', b.L('Tombol urutan', 'Sequence button'));
      const pulse = b.mem('M_PULSE', b.L('Pulsa tombol (dipakai sekali)', 'Button pulse (used once)'));
      const s = [1, 2, 3, 4, 5].map((n) => b.mem(`S${n}`, b.L(`State ${n}`, `State ${n}`)));
      const g = b.output('greenLight', b.L('Lampu hijau', 'Green light'));
      const r = b.output('redLight', b.L('Lampu merah', 'Red light'));
      const y = b.output('yellowLight', b.L('Lampu kuning', 'Yellow light'));
      b.r(s.slice(1).map((x) => NC(x)), [SET(s[0])], 'Init', b.L('Tanpa state lain aktif, mulai di state 1.', 'With no other state active, start in state 1.'));
      b.r([P(btn)], [OUT(pulse)], b.L('Pulsa', 'Pulse'), b.L('Satu pulsa per tekan.', 'One pulse per press.'));
      for (let i = 0; i < 5; i++) b.r([NO(pulse), NO(s[i])], [SET(s[(i + 1) % 5]), RST(s[i]), RST(pulse)], b.L(`State ${i + 1} → ${((i + 1) % 5) + 1}`, `State ${i + 1} → ${((i + 1) % 5) + 1}`), b.L('Pindah satu state; pulsa langsung dihapus supaya rung berikutnya tidak ikut pindah di scan yang sama.', 'Advance one state; the pulse is cleared at once so later rungs do not also advance in the same scan.'));
      b.r([OR(NO(s[0]), NO(s[3]))], [OUT(g)], b.L('Hijau', 'Green'), b.L('Hijau di state 1 dan 4.', 'Green in states 1 and 4.'));
      b.r([OR(NO(s[1]), NO(s[3]))], [OUT(r)], b.L('Merah', 'Red'), b.L('Merah di state 2 dan 4.', 'Red in states 2 and 4.'));
      b.r([OR(NO(s[2]), NO(s[3]))], [OUT(y)], b.L('Kuning', 'Yellow'), b.L('Kuning di state 3 dan 4.', 'Yellow in states 3 and 4.'));
      return b.project(b.L('Urutan lampu', 'Light sequence'), '', 'a4p-light-sequence');
    },
    checks: [{ wait: 20, expect: { greenLight: true, redLight: false } }, ...press('controlButton'), { wait: 20, expect: { greenLight: false, redLight: true } }, ...press('controlButton'), { wait: 20, expect: { yellowLight: true, redLight: false } },
      ...press('controlButton'), { wait: 20, expect: { greenLight: true, redLight: true, yellowLight: true } }, ...press('controlButton'), { wait: 20, expect: { greenLight: false, redLight: false, yellowLight: false } }, ...press('controlButton'), { wait: 20, expect: { greenLight: true } }],
  }),
  I({
    id: 'a4p-ride-safety', origin: { ...A4P, note: 'Task v2-M-62 AmusementRideControl. Speed as an integer RPM analog input. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['wahana', 'amusement ride', 'rem', 'brake', 'kecepatan', 'safety', 'hold to run', 'analog'],
    prompts: { id: ['kontrol wahana: motor hanya jalan selama tombol start ditahan, stop tidak ditekan, sensor pengaman OK, dan kecepatan ≤ 60 rpm; selain itu rem aktif', 'safety wahana dengan rem fail-safe'], en: ['Ride control: motor only while Start is held, Stop released, safety OK and speed ≤ 60 rpm; brake otherwise (fail-safe)'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('StartButton', b.L('Tombol start (tahan)', 'Start button (hold)'));
      const stop = b.input('StopButton', b.L('Tombol stop darurat', 'Emergency stop button'), 'switch');
      const safety = b.input('SafetySensor', b.L('Semua pengaman terkunci', 'All safety interlocks engaged'), 'switch');
      const speed = b.analog('SpeedSensor', b.L('Kecepatan rpm', 'Speed rpm'), 200);
      const motor = b.output('MotorOn', b.L('Motor wahana', 'Ride motor'));
      const brake = b.output('BrakeOn', b.L('Rem', 'Brake'));
      b.r([NO(start), NC(stop), NO(safety), CMP(tag(speed), '<=', k(60))], [OUT(motor)], b.L('Motor', 'Motor'), b.L('Semua syarat harus terpenuhi bersamaan; stop darurat selalu menang.', 'Every condition must hold at once; the emergency stop always wins.'));
      b.r([NC(motor)], [OUT(brake)], b.L('Rem fail-safe', 'Fail-safe brake'), b.L('Rem aktif setiap kali motor tidak jalan.', 'The brake is on whenever the motor is not running.'));
      return b.project(b.L('Keselamatan wahana', 'Ride safety'), '', 'a4p-ride-safety');
    },
    checks: [{ wait: 20, expect: { BrakeOn: true, MotorOn: false } }, { do: { SafetySensor: true, SpeedSensor: 30, StartButton: true }, wait: 20, expect: { MotorOn: true, BrakeOn: false } }, { do: { SpeedSensor: 70 }, wait: 20, expect: { MotorOn: false, BrakeOn: true } },
      { do: { SpeedSensor: 40, StopButton: true }, wait: 20, expect: { MotorOn: false } }, { do: { StopButton: false, SafetySensor: false }, wait: 20, expect: { MotorOn: false, BrakeOn: true } }],
  }),
  I({
    id: 'a4p-shredder', origin: { ...A4P, note: 'Task v2-M-64 ShredderControl. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['shredder', 'penghancur', 'macet', 'jam', 'emergency stop', 'safety relay', 'material'],
    prompts: { id: ['mesin penghancur: start/stop, jalan otomatis saat ada material masuk, berhenti seketika jika e-stop atau sensor macet aktif, safety relay mati saat itu', 'kontrol shredder dengan deteksi macet'], en: ['Shredder: start/stop, auto-run on material in feed, immediate stop on E-stop or jam, safety relay off in those cases'] },
    build: (lang) => {
      const b = new B(lang);
      const start = b.input('StartButton', b.L('Tombol start', 'Start button'));
      const stop = b.input('StopButton', b.L('Tombol stop', 'Stop button'));
      const es = b.input('EmergencyStop', b.L('Emergency stop, ON saat ditekan', 'Emergency stop, ON when pressed'), 'switch');
      const feed = b.input('MaterialInFeed', b.L('Material masuk', 'Material in feed'), 'sensor');
      const jam = b.input('JammedSensor', b.L('Sensor macet', 'Jam sensor'), 'switch');
      const motor = b.output('MotorControl', b.L('Motor shredder', 'Shredder motor'));
      const relay = b.output('SafetyRelay', b.L('Safety relay', 'Safety relay'));
      b.r([NC(es), NC(jam)], [OUT(relay)], b.L('Safety relay', 'Safety relay'), b.L('Relay aktif selama tidak ada e-stop dan tidak macet.', 'The relay is on while there is no E-stop and no jam.'));
      b.r([OR(NO(start), NO(feed), NO(motor)), NC(stop), NO(relay)], [OUT(motor)], b.L('Motor', 'Motor'), b.L('Start atau material masuk menjalankan motor dengan self-holding; stop, e-stop, atau macet menghentikannya.', 'Start or material in feed runs the motor with self-holding; stop, E-stop or jam stops it.'));
      return b.project(b.L('Shredder', 'Shredder'), '', 'a4p-shredder');
    },
    checks: [{ wait: 20, expect: { SafetyRelay: true, MotorControl: false } }, ...press('StartButton'), { wait: 20, expect: { MotorControl: true } }, { do: { JammedSensor: true }, wait: 20, expect: { MotorControl: false, SafetyRelay: false } },
      { do: { JammedSensor: false }, wait: 20, expect: { MotorControl: false } }, { do: { MaterialInFeed: true }, wait: 20, expect: { MotorControl: true } }, { do: { MaterialInFeed: false, EmergencyStop: true }, wait: 20, expect: { MotorControl: false, SafetyRelay: false } }],
  }),
  I({
    id: 'a4p-request-listen', origin: { ...A4P, note: 'Task v2-M-39. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['request', 'done', 'listen', 'handshake', 'state', 'busy', 'permintaan'],
    prompts: { id: ['handshake sederhana: saat ada request sistem sibuk dan berhenti mendengarkan, kembali mendengarkan setelah sinyal done', 'state machine request dan done'], en: ['Simple handshake: a request makes the system busy and stop listening until done'] },
    build: (lang) => {
      const b = new B(lang);
      const req = b.input('request', b.L('Ada permintaan', 'Request'), 'switch');
      const done = b.input('done', b.L('Proses selesai', 'Processing done'), 'switch');
      const busy = b.mem('BUSY', b.L('State 1: sedang memproses', 'State 1: processing'));
      const listen = b.output('listen', b.L('Siap menerima permintaan', 'Listening'));
      b.r([NO(req), NC(busy)], [SET(busy)], b.L('Terima request', 'Accept request'), b.L('Request saat mendengarkan → pindah ke state sibuk.', 'A request while listening moves to busy.'));
      b.r([NO(busy), NO(done)], [RST(busy)], b.L('Selesai', 'Done'), b.L('Done mengembalikan ke state mendengarkan.', 'Done returns to listening.'));
      b.r([NC(busy)], [OUT(listen)], 'listen', b.L('Mendengarkan hanya saat tidak sibuk.', 'Listening only while not busy.'));
      return b.project(b.L('Handshake request/done', 'Request/done handshake'), '', 'a4p-request-listen');
    },
    checks: [{ wait: 20, expect: { listen: true } }, { do: { request: true }, wait: 20, expect: { listen: false } }, { do: { request: false }, wait: 20, expect: { listen: false } }, { do: { done: true }, wait: 20, expect: { listen: true } }],
  }),
  I({
    id: 'a4p-led-and-not', origin: { ...A4P, note: 'Task v1-E-9 LED_Control. Task description adapted; ladder solution written for this dataset.' },
    keywords: ['and not', 'led', 'dua tombol', 'logika dasar', 'nc'],
    prompts: { id: ['LED menyala jika PB1 ditekan dan PB2 tidak ditekan', 'logika PB1 AND NOT PB2'], en: ['LED on when PB1 is pressed and PB2 is not'] },
    build: (lang) => {
      const b = new B(lang);
      const p1 = b.input('PB1', 'PB1'), p2 = b.input('PB2', 'PB2');
      const led = b.output('LED', 'LED');
      b.r([NO(p1), NC(p2)], [OUT(led)], 'LED', b.L('Kontak NO PB1 seri dengan kontak NC PB2.', 'NO PB1 in series with NC PB2.'));
      return b.project('LED_Control', '', 'a4p-led-and-not');
    },
    checks: [{ do: { PB1: true }, wait: 20, expect: { LED: true } }, { do: { PB2: true }, wait: 20, expect: { LED: false } }],
  }),
];
