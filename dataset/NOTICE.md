# Atribusi / Attribution

Sebagian entri dataset (`source: "imported"`) didasarkan pada program atau soal dari proyek open-source berlisensi permisif.
Setiap baris JSONL membawa field `origin` (proyek, URL, lisensi, hak cipta, dan catatan perubahan).
Program ladder di dataset ini ditulis ulang dalam model LadderCircus dan diuji dengan simulator; bila aslinya cacat, perbaikannya dicatat di `origin.note`.

Some entries (`source: "imported"`) are based on programs or tasks from permissively licensed open-source projects.
Each JSONL row carries an `origin` field (project, URL, license, copyright, and a note on what changed).

| Proyek / Project | Lisensi / License | Hak cipta / Copyright |
|---|---|---|
| [openplc-ladder-logic-exercises](https://github.com/Basil-Saad/openplc-ladder-logic-exercises) | MIT | Copyright (c) 2026 Basil Saad Alqahtani |
| [Open-Industry-Project](https://github.com/Open-Industry-Project/Open-Industry-Project) (examples) | MIT | Copyright (c) 2024-present, Automation Industries |
| [Agents4PLC benchmark](https://github.com/Luoji-zju/Agents4PLC_release) | Apache-2.0 | Agents4PLC authors |
| Fixture uji importer (`src/core/import/fixtures`): OpenPLC_Tutorials, HelloWorldLadderLogic | MIT | lihat `src/core/import/fixtures/NOTICE.md` |

Teks lisensi MIT mengharuskan pemberitahuan hak cipta dan izin di atas disertakan; teks lengkap ada di repositori masing-masing.
Apache-2.0: soal diadaptasi (diterjemahkan dan diringkas); solusi ladder ditulis untuk dataset ini.
