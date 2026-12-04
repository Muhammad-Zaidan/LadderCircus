# Dataset Rangkai: prompt → program ladder terverifikasi

Bahan belajar untuk AI pembuat ladder. Setiap program di sini **terbukti benar**:

1. lolos uji perilaku di simulator, misalnya "tekan START → KM1 ON; overload → KM1 OFF";
2. tetap lolos setelah dikonversi ke format JSON AI dan kembali lagi;
3. hasil export-nya ke semua software PLC lolos verifikasi (`npm run verify:exports`).

## Isi

| File | Isi |
|---|---|
| `train.jsonl` | Contoh untuk latihan atau contoh di prompt (program non-holdout × semua variasi prompt × ID/EN) |
| `eval.jsonl` | Soal ujian (holdout): tidak pernah ditunjukkan ke AI sebagai contoh |
| `stats.json` | Jumlah program dan baris |

Setiap baris berformat chat (`system` / `user` / `assistant`), ditambah `checks`: uji perilaku untuk menilai jawaban AI. Format ini bisa langsung dipakai untuk fine-tuning di banyak platform.

Sumber kebenarannya ada di kode, bukan di file ini:
- `src/ai/dataset/fromTemplates.ts`: 17 template × variasi parameter × prompt dalam beberapa gaya bahasa;
- `src/ai/dataset/handmade.ts`: program kasus nyata yang ditulis khusus untuk dataset (pintu otomatis, dua tangan, pompa bergantian, mesin cuci, pintu garasi, penyeberangan, mesin kemas, e-stop dengan reset, dan lainnya).

Buat ulang file ini dengan `npm run dataset:export`.

## Cara dataset dipakai

1. **Contoh otomatis di prompt (sudah aktif).** `src/ai/retrieve.ts` memilih 3 program paling mirip dengan permintaan user (paham istilah Indonesia/Inggris), lalu menyisipkannya ke prompt AI. Cara ini gratis dan langsung berefek.
2. **Ujian kualitas.** `npm run eval:ai` menjalankan AI sungguhan pada soal holdout dan menilai hasilnya dengan simulasi. Laporannya ada di `eval-results/report.md`.

   ```bash
   AI_EVAL_PROVIDER=gemini GEMINI_API_KEY=... npm run eval:ai
   AI_EVAL_PROVIDER=claude ANTHROPIC_API_KEY=... npm run eval:ai
   ```

3. **Fine-tuning (opsional, nanti).** `train.jsonl` siap dipakai bila suatu saat ingin melatih model sendiri.

## Menambah contoh

Tambahkan entri di `handmade.ts`: beberapa variasi prompt (formal, santai, istilah teknisi, Inggris), program yang ditulis dengan `B`, dan `checks`. Jalankan `npm test`: entri baru hanya diterima jika lolos semua uji. Tandai `holdout: true` (dengan `ioHint`) bila ingin menjadikannya soal ujian.
