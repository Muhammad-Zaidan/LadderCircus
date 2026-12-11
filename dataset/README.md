# Dataset LadderCircus: prompt → program ladder terverifikasi

Bahan belajar untuk AI pembuat ladder. Setiap program di sini **terbukti benar**:

1. lolos uji perilaku di simulator, misalnya "tekan START → KM1 ON; overload → KM1 OFF";
2. tetap lolos setelah dikonversi ke format JSON AI dan kembali lagi;
3. hasil export-nya ke semua software PLC lolos verifikasi (`npm run verify:exports`).

## Isi

| File | Isi |
|---|---|
| `train.jsonl` | Program kurasi (template, buatan tangan, impor open-source) × semua variasi prompt × ID/EN |
| `eval.jsonl` | Soal ujian kurasi (holdout): tidak pernah ditunjukkan ke AI sebagai contoh |
| `synthetic-train.jsonl.gz` | Ribuan program sintetis terverifikasi (lihat di bawah), format sama, dikompres gzip |
| `synthetic-eval.jsonl.gz` | Soal ujian sintetis (holdout) |
| `stats.json` | Jumlah program dan baris per sumber dan per keluarga |
| `NOTICE.md` | Atribusi dan lisensi untuk entri hasil impor |

Setiap baris berformat chat (`system` / `user` / `assistant`), ditambah `checks`: uji perilaku untuk menilai jawaban AI. Format ini bisa langsung dipakai untuk fine-tuning di banyak platform.

Sumber kebenarannya ada di kode, bukan di file ini:
- `src/ai/dataset/fromTemplates.ts`: 17 template × variasi parameter × prompt dalam beberapa gaya bahasa;
- `src/ai/dataset/handmade.ts`: program kasus nyata yang ditulis khusus untuk dataset (pintu otomatis, dua tangan, pompa bergantian, mesin cuci, pintu garasi, penyeberangan, mesin kemas, e-stop dengan reset, dan lainnya);
- `src/ai/dataset/imported.ts`: program dan soal dari proyek open-source berlisensi permisif (MIT/Apache-2.0), ditulis ulang dan diuji, dengan atribusi di field `origin` dan `NOTICE.md`;
- `src/ai/dataset/synth/`: generator sintetis (lihat bagian berikut).

## Dataset sintetis (ribuan program)

Program ladder open-source berlisensi bebas yang bisa dibaca mesin ternyata sangat sedikit di internet (kebanyakan berupa gambar, tanpa lisensi, atau GPL). Karena itu sebagian besar volume dataset dibuat oleh generator, **tetapi tidak ada yang dipercaya begitu saja**:

1. **12 keluarga mesin**: motor start/stop (multi-lokasi, overload, E-stop, syarat jalan, horn peringatan, batas waktu), start berurutan (stop serentak atau terbalik), fungsi timer (on/off delay, pulsa, lampu tangga, kedip, tunda lalu mati otomatis), counter, kontrol analog dengan histeresis, alarm dengan acknowledge, logika kombinasi, toggle, dua arah dengan interlock/limit/jog, tangki dengan pelampung, lampu lalu lintas, pompa bergantian. Ditambah **program gabungan** dua mesin dalam satu PLC.
2. **Parameter acak** (berbasis seed, hasilnya sama setiap kali dijalankan) dan **beberapa gaya bahasa** per program: formal, santai, istilah teknisi, Inggris.
3. Setiap program membawa **uji perilaku** yang diturunkan dari parameternya, termasuk cek "diam saat power-up" dan sampling ulang satu scan kemudian (agar output yang berkedip per scan tidak lolos karena kebetulan).
4. **Verifikasi penuh**: semua program harus lolos uji di simulator dan round trip JSON AI (`SYNTH_FULL=1 npx vitest run src/dev/synth-verify.test.ts`). Sampel program juga melewati verifikasi export ke semua format PLC (`npm run verify:exports`).
5. **Uji mutasi**: setiap kontak di program dibalik satu per satu (NO↔NC, edge→NO), dan uji perilaku harus mendeteksi kerusakan itu. Skor saat ini: **100%** mutan terdeteksi di semua keluarga. Artinya uji-ujinya benar-benar memeriksa logika, bukan sekadar formalitas.

Retrieval memakai entri sintetis satu-mesin sebagai contoh (gabungan dilewati karena separuh isinya tidak relevan), maksimal satu contoh per keluarga.

Buat ulang file ini dengan `npm run dataset:export` (menjalankan verifikasi penuh dulu).

## Cara dataset dipakai

1. **Contoh otomatis di prompt (sudah aktif).** `src/ai/retrieve.ts` memilih 3 program paling mirip dengan permintaan user (paham istilah Indonesia/Inggris), lalu menyisipkannya ke prompt AI. Cara ini gratis dan langsung berefek.
2. **Ujian kualitas.** `npm run eval:ai` menjalankan AI sungguhan pada soal holdout dan menilai hasilnya dengan simulasi. Laporannya ada di `eval-results/report.md`.

   ```bash
   AI_EVAL_PROVIDER=gemini GEMINI_API_KEY=... npm run eval:ai
   AI_EVAL_PROVIDER=claude ANTHROPIC_API_KEY=... npm run eval:ai
   # soal sintetis, dibatasi 20 program, bahasa Indonesia saja:
   AI_EVAL_SET=synthetic AI_EVAL_LIMIT=20 AI_EVAL_LANGS=id AI_EVAL_PROVIDER=gemini GEMINI_API_KEY=... npm run eval:ai
   ```

3. **Fine-tuning (opsional, nanti).** `train.jsonl` + `synthetic-train.jsonl.gz` (belasan ribu baris) siap dipakai bila suatu saat ingin melatih model sendiri.

## Menambah contoh

Tambahkan entri di `handmade.ts`: beberapa variasi prompt (formal, santai, istilah teknisi, Inggris), program yang ditulis dengan `B`, dan `checks`. Jalankan `npm test`: entri baru hanya diterima jika lolos semua uji. Tandai `holdout: true` (dengan `ioHint`) bila ingin menjadikannya soal ujian.
