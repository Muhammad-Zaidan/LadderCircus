# LadderCircus: ladder PLC dari prompt, template, editor, dan simulasi

Web app untuk membuat program ladder PLC: tulis kebutuhan mesin (AI), pilih template parametrik, atau gambar sendiri. Jalankan simulasi dengan animasi mesin, lalu buka hasilnya di software PLC. Semuanya berjalan di browser (situs statis). Satu-satunya server opsional adalah proxy AI gratis (Cloudflare Worker).

## Fitur

| Fitur | Keterangan |
|---|---|
| Editor ladder | Palet ketuk/seret, sisip seri/paralel, pilih grup, undo/redo, rung naik/turun/duplikat |
| Simulator scan-cycle | NO/NC, tepi P/N, coil, set/reset, TON/TOF/TP, CTU/CTD, compare, MOV/ADD/SUB/MUL/DIV/INC/DEC, input analog |
| 17 template parametrik | Motor (DOL, star-delta, forward-reverse, sequential, jog), proses (conveyor, level tangki, mixing, pengisian botol), umum (lalu lintas, parkir, lampu tangga, alarm), lanjutan (level analog, suhu, pick & place, lift 3 lantai) |
| Prompt AI | Gratis via proxy (kuota harian), atau BYOK Gemini / Claude. Hasil AI divalidasi ketat dan diperbaiki otomatis satu kali |
| Visualisasi | Animasi mesin dengan model fisik (sensor bergerak sendiri), timing diagram, dan mode cerita dengan skenario otomatis |
| Uji pabrik (virtual commissioning) | Program apa pun, termasuk hasil AI, disambungkan ke salah satu dari 9 pabrik virtual lewat wiring I/O yang dipetakan otomatis. Lalu dijalankan uji penerimaan, pemantauan kondisi berbahaya, KPI, dan matriks gangguan (sensor macet, aktuator mati). Laporan bisa diunduh |
| Export | Lihat tabel di bawah |
| Lainnya | Bahasa Indonesia/Inggris, desktop dan HP, mode gelap, tersimpan di browser |

### Export

| Software | File | Cara buka |
|---|---|---|
| Omron CX-Programmer | `.cxp` + `.cxt` (proyek CP1E-NA) | File → Open |
| Mitsubishi GX Works2 | CSV program (UTF-16, format GX) | Edit → Read from CSV File |
| Mitsubishi GX Works3 | CSV program (UTF-16, format GX) | Edit → Import File |
| Schneider Machine Expert Basic / SoMachine Basic | `.smbp` (proyek TM221CE16R) | Open |
| Schneider Machine Expert / CODESYS | PLCopen XML dengan badan Ladder (LD) | Project → Import PLCopenXML |
| IEC 61131-3 | Structured Text | salin ke POU |

File proyek GX Works (`.gxw`/`.gx3`) tidak bisa dibuat di luar software Mitsubishi; impor CSV adalah jalur resmi Mitsubishi.

## Bagaimana export diverifikasi

Software vendor tidak bisa dijalankan di lingkungan ini, jadi setiap format diuji dengan cara lain (`npm run verify:exports`):

1. **PLCopen XML** divalidasi terhadap skema resmi TC6 v2.01.
2. **`.smbp`** dibangun di atas kerangka file yang disimpan oleh Machine Expert Basic sendiri, dan strukturnya dibandingkan elemen per elemen.
3. **`.cxp`/`.cxt`** dibandingkan dengan struktur file asli CX-Programmer. File `.cxp` didekompres ulang dengan dekoder PKWARE DCL independen.
4. **Emulator independen** untuk setiap format menjalankan *file hasil export* (mnemonic dari `.cxp`, CSV GX, IL di dalam `.smbp`, graf ladder PLCopen) scan demi scan, lalu membandingkannya dengan simulator. Uji ini mencakup semua template dan 40 program acak.

Status tetap "belum diverifikasi di software asli" sampai file dibuka di software vendor.

## Menjalankan

```bash
npm install
npm run dev             # http://localhost:5173
npm test                # unit test: simulator, template, AI, worker, visualisasi
npm run verify:exports  # verifikasi semua format export (butuh python3 dan xmllint)
npm run build           # situs statis di dist/
```

Proxy AI gratis: lihat `worker/README.md`. Saat build, isi `VITE_AI_ENDPOINT` dengan URL worker.

## Deploy ke Vercel

Konfigurasi sudah ada di `vercel.json` (Vite, output `dist/`, cache aset). Routing memakai hash (`#/editor`), jadi tidak perlu aturan rewrite.

1. Buka https://vercel.com/new, pilih **Import** pada repo `LadderCircus`, lalu **Deploy**. Pengaturan build terisi otomatis.
2. Setiap push ke `main` akan ter-deploy otomatis; branch lain mendapat preview URL.
3. (Opsional) Setelah proxy AI gratis di-deploy, isi Environment Variable `VITE_AI_ENDPOINT` dengan URL worker, lalu redeploy. Tambahkan domain Vercel ke `ALLOWED_ORIGINS` di worker. Tanpa variabel ini, AI tetap bisa dipakai dengan API key sendiri (Gemini/Claude).

## Uji pabrik (virtual commissioning)

Tab **Uji pabrik** di mode simulasi menguji program terhadap mesin virtual sebelum program menyentuh mesin sungguhan, seperti alur emulasi/virtual commissioning di industri:

1. **Model pabrik**: tangki 2 sakelar level, bak penampung dengan pompa kuras, tangki level analog, oven, tangki mixing, conveyor penghitung, pengisi botol, pick & place 2 sumbu, lift 3 lantai, dan pintu gerbang geser dengan photo-eye. Semuanya memakai fisika sederhana yang menggerakkan sensor sendiri.
2. **Wiring I/O**: setiap sinyal pabrik dipetakan ke tag program dari nama dan keterangannya (misalnya `POMPA1`, `FLOAT_LO`, `B2 "High level float"`). Tersedia opsi sensor NC dan skala penuh analog, yang dibaca dari keterangan tag seperti `0–1000 = 0–150 °C`.
3. **Gangguan langsung**: saat simulasi berjalan, sensor bisa dibuat macet OFF/ON dan aktuator dibuat mati.
4. **Uji commissioning**: skrip operator berjalan di waktu simulasi. Kondisi berbahaya dipantau setiap scan (tangki meluap, tabrakan, pintu menutup ke mobil, motor dua arah, lift melewati ujung), bersama cek fungsi dan KPI. Setelah itu uji diulang dengan satu gangguan per sinyal, dan hasilnya diberi label aman, proses terganggu, atau tidak aman, lengkap dengan saran perbaikan. Laporan bisa diunduh sebagai Markdown.

Kode: `src/vc/`. Test `src/vc/vc.test.ts` memastikan semua template yang punya pabrik lulus uji. Test itu juga memastikan matriks gangguan menemukan titik lemah yang diketahui (misalnya LS_HIGH putus membuat tangki meluap), dan program tangki dari dataset terpetakan serta lulus.

## Struktur

```
src/core/          model ladder, alamat per brand, simulator
src/core/export/   exporter per software (+ kerangka .smbp)
src/ai/            format JSON AI, validator, prompt, provider
src/templates/     template parametrik
src/viz/           model fisik, scene animasi, timing diagram, cerita, skenario
src/vc/            uji pabrik: spesifikasi sinyal, wiring otomatis, gangguan, runner, laporan
src/ui/            editor, simulasi, I/O, penjelasan, export
worker/            proxy AI gratis (Cloudflare Worker)
tools/verify/      skema, pengecek struktur, emulator
```

Program ini adalah draft dan wajib direview serta diuji oleh orang yang kompeten sebelum dijalankan di mesin sungguhan.
