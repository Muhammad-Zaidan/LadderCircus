/** Guided demo per template: timed input actions with a caption, played on simulation time. */
export interface ScenarioStep { wait: number; set?: Record<string, boolean>; say: { id: string; en: string } }

const press = (name: string, id: string, en: string, wait = 400): ScenarioStep[] => [
  { wait, set: { [name]: true }, say: { id, en } },
  { wait: 300, set: { [name]: false }, say: { id, en } },
];

export const SCENARIOS: Record<string, ScenarioStep[]> = {
  dol: [
    ...press('START', 'Tekan START. KM1 hidup, dan kontak KM1 di cabang paralel ikut menutup.', 'Press START. KM1 energises and its own contact in the parallel branch closes.'),
    { wait: 2200, say: { id: 'START sudah dilepas, tapi motor tetap jalan: inilah self-holding.', en: 'START is released, yet the motor keeps running: that is self-holding.' } },
    ...press('STOP', 'Tekan STOP. Kontak NC STOP membuka, sehingga KM1 dan penguncinya lepas.', 'Press STOP. The NC STOP contact opens, KM1 and its latch drop.', 2500),
    ...press('START', 'Jalankan lagi.', 'Start again.', 1500),
    { wait: 2000, set: { OL: true }, say: { id: 'Overload trip! Kontak NC OL membuka dan motor mati demi keamanan.', en: 'Overload trips! The NC OL contact opens and the motor stops for safety.' } },
    { wait: 2500, set: { OL: false }, say: { id: 'TOR di-reset. Motor tidak hidup sendiri; harus ditekan START lagi.', en: 'Overload reset. The motor does not restart by itself; START is needed again.' } },
  ],
  'star-delta': [
    ...press('START', 'Tekan START. Main dan bintang hidup, dan T_STAR mulai menghitung.', 'Press START. Main and star close, T_STAR starts counting.'),
    { wait: 6000, say: { id: 'Perhatikan: bintang lepas dulu, ada jeda singkat, baru segitiga masuk.', en: 'Watch: star drops first, a short gap, then delta closes.' } },
    { wait: 3000, say: { id: 'Motor sekarang jalan penuh dalam hubungan segitiga.', en: 'The motor now runs at full speed in delta.' } },
    ...press('STOP', 'Tekan STOP. Semua kontaktor lepas.', 'Press STOP. Every contactor drops.', 1500),
  ],
  'fwd-rev': [
    ...press('FWD', 'Tekan FWD: motor putar maju.', 'Press FWD: the motor runs forward.'),
    ...press('REV', 'Tekan REV saat maju: interlock tombol memutus maju lebih dulu.', 'Press REV while running forward: the push-button interlock cuts forward first.', 2500),
    ...press('STOP', 'STOP.', 'STOP.', 2500),
    ...press('REV', 'Sekarang REV dari keadaan berhenti: putar mundur.', 'Now REV from standstill: runs in reverse.', 1200),
    ...press('STOP', 'STOP.', 'STOP.', 2500),
  ],
  sequential: [
    ...press('START', 'Tekan START. Motor 1 hidup, motor lain menyusul satu per satu.', 'Press START. Motor 1 starts, the others follow one by one.'),
    { wait: 12000, say: { id: 'Semua motor sudah jalan berurutan, sehingga arus start tidak menumpuk.', en: 'All motors are running in sequence, so starting currents never add up.' } },
    ...press('STOP', 'STOP mematikan semuanya sekaligus.', 'STOP stops them all at once.', 1000),
  ],
  jog: [
    { wait: 400, set: { JOG: true }, say: { id: 'Tahan JOG: motor jalan hanya selama ditahan.', en: 'Hold JOG: the motor runs only while held.' } },
    { wait: 2000, set: { JOG: false }, say: { id: 'Lepas JOG: motor berhenti.', en: 'Release JOG: the motor stops.' } },
    ...press('START', 'START: motor jalan terus (self-holding).', 'START: continuous run (self-holding).', 1500),
    ...press('STOP', 'STOP.', 'STOP.', 2500),
  ],
  'conveyor-count': [
    ...press('START', 'Tekan START. Conveyor jalan dan sensor menghitung setiap produk.', 'Press START. The conveyor runs and the sensor counts every product.'),
    { wait: 15000, say: { id: 'Saat hitungan mencapai batch, conveyor berhenti sendiri.', en: 'When the count reaches the batch, the conveyor stops itself.' } },
    ...press('RESET', 'RESET mengosongkan hitungan untuk batch baru.', 'RESET clears the count for a new batch.', 3000),
  ],
  'tank-level': [
    { wait: 400, set: { AUTO: true }, say: { id: 'Selector ke AUTO. Pompa mengisi dari level rendah sampai tinggi, lalu menunggu air turun lagi.', en: 'Selector to AUTO. The pump fills from low to high, then waits for the level to drop.' } },
    { wait: 20000, say: { id: 'Perhatikan histeresis: pompa tidak hidup-mati di satu titik.', en: 'Note the hysteresis: the pump does not chatter at one level.' } },
  ],
  'analog-level': [
    { wait: 400, set: { AUTO: true }, say: { id: 'AUTO. Level analog diskalakan ke persen dan dibandingkan dengan setpoint.', en: 'AUTO. The analog level is scaled to percent and compared with setpoints.' } },
    { wait: 20000, say: { id: 'Pompa mengikuti setpoint bawah dan atas.', en: 'The pump follows the low and high setpoints.' } },
  ],
  temperature: [
    { wait: 400, set: { RUN: true }, say: { id: 'Heater ON. Suhu naik sampai batas atas, lalu heater mati dan suhu turun pelan.', en: 'Heater ON. Temperature rises to the upper limit, then the heater switches off and it cools slowly.' } },
    { wait: 25000, say: { id: 'Siklus on/off menjaga suhu di sekitar setpoint.', en: 'The on/off cycle keeps the temperature around the setpoint.' } },
  ],
  mixing: [
    ...press('START', 'START: isi → aduk → kuras berjalan otomatis lewat langkah SET/RESET.', 'START: fill → mix → drain run automatically through SET/RESET steps.'),
    { wait: 25000, say: { id: 'Satu siklus selesai; tekan START untuk siklus berikutnya.', en: 'One cycle done; press START for the next.' } },
  ],
  filling: [
    ...press('START', 'START: conveyor berhenti tepat di bawah nozzle, mengisi, lalu jalan lagi.', 'START: the conveyor stops under the nozzle, fills, then moves on.'),
    { wait: 20000, say: { id: 'Tepi naik sensor memastikan setiap botol hanya diisi sekali.', en: 'The sensor\'s rising edge makes sure every bottle is filled once.' } },
  ],
  traffic: [
    { wait: 400, set: { RUN: true }, say: { id: 'RUN: empat timer berantai membuat siklus hijau–kuning–merah untuk dua arah.', en: 'RUN: four chained timers make the green–yellow–red cycle for both directions.' } },
    { wait: 28000, say: { id: 'Saat T4 selesai, T1 reset dan siklus berulang.', en: 'When T4 is done, T1 resets and the cycle repeats.' } },
  ],
  parking: [
    ...press('SENS_IN', 'Mobil masuk: COUNT bertambah.', 'Car in: COUNT goes up.'),
    ...press('SENS_IN', 'Mobil masuk lagi.', 'Another car in.', 800),
    ...press('SENS_OUT', 'Mobil keluar: COUNT berkurang.', 'Car out: COUNT goes down.', 1200),
  ],
  'stair-light': [
    ...press('PB_DOWN', 'Tekan tombol bawah: lampu menyala.', 'Press the downstairs button: the lamp turns on.'),
    ...press('PB_UP', 'Sampai atas, tekan tombol atas: lampu mati.', 'At the top, press the upstairs button: the lamp turns off.', 3000),
    ...press('PB_UP', 'Nyalakan lagi dan biarkan: timer akan mematikannya.', 'Turn it on again and leave it: the timer switches it off.', 1500),
  ],
  alarm: [
    { wait: 400, set: { FAULT: true }, say: { id: 'Gangguan masuk: lampu berkedip dan buzzer bunyi.', en: 'Fault: the lamp flashes and the buzzer sounds.' } },
    ...press('ACK', 'ACK: buzzer diam, dan lampu menyala tetap selama gangguan masih ada.', 'ACK: buzzer silent, lamp steady while the fault is present.', 3000),
    { wait: 2500, set: { FAULT: false }, say: { id: 'Gangguan hilang. Alarm tetap tercatat sampai di-RESET.', en: 'The fault clears. The alarm stays latched until RESET.' } },
    ...press('RESET', 'RESET: kembali normal.', 'RESET: back to normal.', 2500),
  ],
  'pick-place': [
    ...press('START', 'START satu siklus: turun, jepit, naik, geser, turun, lepas, naik, kembali.', 'START one cycle: down, grip, up, slide, down, release, up, back.'),
    { wait: 9000, say: { id: 'Setiap langkah menunggu limit switch, sehingga silinder tidak pernah bertabrakan.', en: 'Every step waits for its limit switch, so cylinders never collide.' } },
  ],
  elevator: [
    ...press('CALL3', 'Panggil lantai 3: kabin naik dan melewati lantai 2.', 'Call floor 3: the car goes up past floor 2.'),
    { wait: 6000, say: { id: 'Sensor lantai 3 menghapus panggilan dan motor berhenti.', en: 'The floor 3 sensor clears the call and the motor stops.' } },
    ...press('CALL1', 'Panggil lantai 1: kabin turun.', 'Call floor 1: the car goes down.'),
    { wait: 6000, say: { id: 'Interlock naik/turun mencegah kedua kontaktor hidup bersamaan.', en: 'The up/down interlock prevents both contactors at once.' } },
  ],
};
