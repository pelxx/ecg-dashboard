# ECG Telemetry Dashboard — Kesimpulan Proyek & Penjelasan Setiap File

Dokumen ini merangkum keseluruhan proyek **ECG Telemetry Dashboard**, arsitekturnya,
kontrak data/MQTT, model keamanan, serta penjelasan fungsi setiap file yang ada di
repository (di luar `node_modules`, `.next`, dan `.git`).

---

## 1. Kesimpulan Proyek

Aplikasi ini adalah dashboard web untuk memantau sinyal ECG tiga lead secara
realtime. Perangkat (ESP32) mengirim paket sampel ECG melalui MQTT ke broker;
browser pelanggan (dengan akun subscribe-only) berlangganan topik realtime,
mem-parse payload, menyimpan sampel ke buffer sirkular, lalu menggambarnya di
`<canvas>`.

Fungsi utama yang sudah berjalan:

- Login Firebase Authentication (email/password) dengan sesi per-tab.
- Dashboard ringkasan perangkat, status koneksi MQTT, BPM, dan aktivitas terakhir.
- Monitor ECG realtime Lead I/II/III dengan kontrol jendela waktu, sensitivitas,
  auto-scale, freeze, grid, dan panning.
- Assignment pasien ke perangkat.
- Rekaman ECG (mulai/stop), snapshot manual, riwayat, unduh CSV, hapus rekaman,
  dan interpretasi oleh dokter.
- Manajemen user dan role `master`, `doctor`, `nurse` melalui API server dengan
  Firebase Admin SDK.
- Tema terang/gelap dan logout otomatis setelah 15 menit tidak aktif (selama
  tidak ada rekaman berjalan).

Kesimpulan singkat: aplikasi sudah berupa sistem full-stack yang lengkap secara
fitur, dengan pemisahan jelas antara **client (Firebase Web SDK + MQTT WSS)** dan
**server (Next.js Route Handlers + Firebase Admin)**. Batas keamanan yang
sesungguhnya berada pada **Firebase Rules** dan **ACL broker MQTT**, bukan pada
pengecekan izin di UI.

---

## 2. Arsitektur

```text
┌──────────────┐   MQTT/TCP    ┌──────────────┐   MQTT/WSS   ┌──────────────────┐
│ Perangkat    │ ────────────► │ Broker MQTT  │ ───────────► │ Browser (React)  │
│ ESP32        │               │ (Avisha)     │              │ Next.js App      │
└──────────────┘               └──────────────┘              └────────┬─────────┘
                                                                       │
                                              Firebase Web SDK (Auth + RTDB)
                                                                       │
                                                              ┌────────▼─────────┐
                                                              │ Firebase         │
                                                              │ Auth + RTDB      │
                                                              └────────▲─────────┘
                                                                       │ Admin SDK
                                                              ┌────────┴─────────┐
                                                              │ Next.js API      │
                                                              │ Route Handlers   │
                                                              └──────────────────┘
```

Lapisan aplikasi:

| Lapisan | Lokasi | Tanggung jawab |
| --- | --- | --- |
| Halaman (App Router) | `app/` | Routing, guard halaman, komposisi layout |
| Komponen UI | `components/` | Tampilan, form, canvas ECG, modal |
| State & efek | `hooks/` | Langganan realtime, buffer, lifecycle rekaman |
| Layanan data | `services/` | Firebase RTDB, MQTT, parser, CRUD rekaman |
| API server | `app/api/` | Operasi istimewa (Admin SDK) dengan verifikasi token |
| Aturan & tipe | `lib/`, `types/`, `constants/`, `utils/` | Izin, tipe, konstanta, util murni |

---

## 3. Alur Data

### 3.1 Telemetri realtime

1. Perangkat mem-publish paket ECG ke `ECG_TA/ecg/{deviceId}/realtime` dan status
   ke `ECG_TA/devices/{deviceId}/status`.
2. Browser (setelah login) berlangganan `ECG_TA/ecg/+/realtime` dan
   `ECG_TA/devices/+/status` dengan QoS 0 melalui WebSocket.
3. `mqtt-parser.ts` memvalidasi topik (harus 4 segmen, namespace `ECG_TA`),
   mengambil `deviceId` dari payload atau topik, lalu memvalidasi `lead1/2/3`.
4. `useMQTT.ts` menyimpan sampel per perangkat di `CircularBuffer`, mendeteksi
   reboot (waktu mundur) dan drop data (`chunkSeq` tidak berurutan), serta
   menghitung BPM.
5. `ECGCanvas.tsx` menggambar sinyal dengan skala Y (mV) dan sumbu X waktu.

### 3.2 Rekaman

1. `createRecordingSession` membuat node `records/{recordKey}` lalu menandai
   `devices/{deviceId}.isRecording = true` dan `recordingKey`.
2. Setiap batch sampel ditulis append-only ke
   `records/{recordKey}/data/{startMillis}` (array nilai per lead + interval).
3. Saat berhenti, `finishRecordingSession` menulis `durationMs`, `sampleCount`,
   `sampleRateHz`, dan melepas status rekaman perangkat.
4. Snapshot manual disimpan sebagai record sekali tulis dengan `note`
   `"Manual Snapshot"`.
5. Laporan membaca metadata saja (proyeksi eksplisit) agar subtree `data` tidak
   ikut masuk state daftar; waveform baru dibaca saat detail dibuka.

### 3.3 Operasi istimewa (server)

- Buat/ubah/nonaktifkan user → `POST /api/users`, `PATCH /api/users/{uid}`.
- Simpan/hapus assignment → `PUT/DELETE /api/devices/{deviceId}/assignment`.
- Hapus rekaman besar (batch delete) → `DELETE /api/records/{recordId}`.
- Simpan interpretasi → `PATCH /api/records/{recordId}/interpretation`.
- Profil sendiri → `GET /api/me`.

Semua endpoint memverifikasi Firebase ID token (`Authorization: Bearer ...`),
status user aktif, dan izin role sebelum memakai Admin SDK.

---

## 4. Kontrak MQTT

### 4.1 Topik

| Keperluan | Topik | Arah |
| --- | --- | --- |
| ECG realtime | `ECG_TA/ecg/{deviceId}/realtime` | device → browser |
| Status perangkat | `ECG_TA/devices/{deviceId}/status` | device → browser |
| Perintah reset | `devices/{deviceId}/commands` | browser → device |

Browser hanya berlangganan dua topik pertama. Wildcard `+` hanya satu level dan
tetap tunduk pada ACL broker. `granted qos: 128` pada log SUBACK berarti
**subscribe ditolak** broker.

### 4.2 Payload ECG

```json
{
  "deviceId": "device-01",
  "startMillis": 1730000000000,
  "sampleIntervalMs": 4,
  "sampleRateHz": 250,
  "lead1": [0.12, 0.18, 0.09],
  "lead2": [0.08, 0.11, 0.07],
  "lead3": [-0.04, 0.02, 0.01],
  "bpm": 72,
  "chunkSeq": 1
}
```

Aturan validasi (`services/mqtt-parser.ts`):

- `startMillis` boleh diganti `timestamp`; nilai < `1e11` dianggap detik dan
  dikali 1000.
- Interval diambil dari `sampleIntervalMs`, `intervalMs`, atau `interval`.
  Jika tidak ada, memakai `sampleRateHz`, lalu default `constants/ecg.ts`
  (≈853.33 Hz). Interval harus > 0 dan ≤ 5000 ms.
- `lead1`, `lead2`, `lead3` harus array angka (boleh kosong) dan tidak melebihi
  `MQTT_MAX_SAMPLES_PER_LEAD`. Minimal satu lead harus berisi sampel.
- `bpm` dan `chunkSeq` opsional.
- Nilai lead dinyatakan dalam **milivolt (mV)**. Perangkat bertanggung jawab
  melakukan konversi ADC → mV (mis. `value / 1000`); dashboard tidak melakukan
  scaling tambahan (`normalizeEcgValue` bersifat identitas).

### 4.3 Payload status

```json
{
  "online": true,
  "sampleRateHz": 200,
  "uptimeSeconds": 120,
  "streaming": true,
  "lastSeen": 1730000000000
}
```

`lastSeen` juga menerima detik epoch; jika tidak ada, dipakai waktu terima.

### 4.4 Perintah reset

```json
{ "command": "reset", "requestedAt": 1730000000000 }
```

Publikasi reset hanya aktif jika akun publisher dan
`NEXT_PUBLIC_MQTT_RESET_PUBLISH_ENABLED=true` tersedia.

### 4.5 Urutan sampel

`chunkSeq` dipakai untuk mendeteksi paket hilang/duplikat. Buffer di-reset bila
timestamp perangkat mundur (indikasi reboot). Rekaman menulis chunk ke key
`Math.round(startMillis)` sehingga satu timestamp hanya boleh satu chunk.

---

## 5. Model Peran & Izin

Sumber kebenaran: `lib/permissions.ts`.

| Izin | master | doctor | nurse |
| --- | --- | --- | --- |
| Lihat dashboard/perangkat/ECG | ✔ | ✔ | ✔ |
| Rekam ECG & snapshot | ✔ | ✔ | ✔ |
| Riwayat rekaman | ✔ | ✔ | ✔ |
| Unduh rekaman (CSV) | ✔ | ✔ | ✘ |
| Hapus rekaman | ✔ | ✘ | ✘ |
| Edit interpretasi | ✔ | ✔ | ✘ |
| Lihat laporan | ✔ | ✔ | ✔ |
| Kelola user/role | ✔ | ✘ | ✘ |
| Kelola perangkat & assignment | ✔ | ✘ | ✘ |

Catatan:

- `nurse`: `viewReports: true`, `downloadRecordings: false`,
  `editInterpretation: false`, `deleteRecordings: false`.
- Menu navigasi difilter berdasarkan izin (`navigationItems`).
- `ProtectedPage` menolak akses dan `AccessDenied` menampilkan 403.
- Pengecekan UI **bukan** batas keamanan; API dan Rules tetap memeriksa ulang.

---

## 6. Skema Firebase & Aturan Keamanan

### 6.1 Node utama

```text
users/{uid}
  displayName, email, role, status, createdAt, updatedAt

devices/{deviceId}
  assignment { patientId, patientName, age, gender, doctor, admissionDate }
  status, lastSeen, isRecording, recordingKey, telemetry {...}

records/{recordId}
  createdAt, note, deviceId, patientId, patientName, patientNameLower,
  patientAge, patientGender, durationMs, sampleCount, sampleRateHz,
  interpretation, interpretationBy, interpretationByRole, interpretationAt,
  data/{startMillis} { lead1[], lead2[], lead3[], sampleIntervalMs }
```

### 6.2 `database.rules.json`

- Root `.read`/`.write` = `false` (deny by default).
- `users` hanya bisa dibaca master aktif; tulisan user melalui Admin SDK.
- `devices` dapat dibaca user aktif; assignment ditulis via API; field rekaman
  dibatasi per path.
- `records` dapat dibaca user aktif; pembuatan/append chunk dibatasi; hapus
  rekaman hanya master; interpretasi hanya role berwenang.
- Validasi tipe/panjang field penting.

File ini **gitignored** dan **tidak otomatis ter-deploy**. Harus ditinjau lalu
dideploy manual (Firebase Console / CLI) setelah aplikasi dipasang.

---

## 7. Halaman & Routing

| Path | File | Fungsi |
| --- | --- | --- |
| `/` | `app/page.tsx` | Login |
| `/dashboard` | `app/dashboard/page.tsx` | Ringkasan perangkat |
| `/devices` | `app/devices/page.tsx` | Daftar perangkat / monitor (`?key=`) |
| `/reports` | `app/reports/page.tsx` | Riwayat & analisis rekaman |
| `/users` | `app/users/page.tsx` | Manajemen user (master) |
| `/patients` | `app/patients/page.tsx` | Redirect ke `/devices` |

---

## 8. Penjelasan Setiap File

### 8.1 Root

| File | Penjelasan |
| --- | --- |
| `.env.local` | Variabel environment lokal (Firebase Web/Admin + MQTT). Berisi kredensial; **tidak boleh** dibagikan atau di-commit. Nilai tidak didokumentasikan di sini. |
| `.gitignore` | Mengabaikan `node_modules`, `.next`, `out`, build, file env, `next-env.d.ts`, `*.tsbuildinfo`, serta dokumen internal (`TEST_RESULTS.md`, `IMPLEMENTATION_LOG.md`, `CODE_REVIEW_REPORT.md`) dan `database.rules.json`. |
| `.vercelignore` | Mengecualikan folder `pengujian-kom/` dari deployment Vercel. |
| `README.md` | Dokumentasi proyek: fitur, teknologi, cara menjalankan, env, kontrak MQTT, aturan akses, halaman, dan struktur data. |
| `package.json` | Metadata proyek, skrip `dev`/`build`/`start`/`lint`, serta dependensi (Next 16, React 19, Firebase, mqtt, Tailwind 4, dsb.). |
| `package-lock.json` | Lockfile resolusi dependensi npm. |
| `next.config.ts` | Konfigurasi Next.js; saat ini kosong (hanya komentar). |
| `tsconfig.json` | Konfigurasi TypeScript: strict, `noEmit`, alias `@/*` → root, plugin Next. |
| `next-env.d.ts` | Deklarasi tipe otomatis Next.js (generated). |
| `tsconfig.tsbuildinfo` | Cache build TypeScript (generated, gitignored). |
| `eslint.config.mjs` | Konfigurasi ESLint flat config memakai `next/core-web-vitals` dan `next/typescript`, dengan ignore folder build. |
| `postcss.config.mjs` | Konfigurasi PostCSS untuk plugin `@tailwindcss/postcss`. |
| `database.rules.json` | Aturan Realtime Database least-privilege (deny-by-default, validasi field, pembatasan role). Gitignored; deploy manual. |

### 8.2 `app/` — halaman

| File | Penjelasan |
| --- | --- |
| `app/layout.tsx` | Root layout: font Geist, metadata (judul, ikon `logo.jpg`), dan hierarki provider `AuthProvider → ThemeProvider → MQTTProvider`. |
| `app/page.tsx` | Halaman login: form email/password, toggle lihat password, `browserSessionPersistence`, redirect berdasarkan role, penanganan error autentikasi. |
| `app/globals.css` | Import Tailwind, variabel warna tema terang/gelap, style dasar body, dan kelas komponen seperti `.field-input`. |
| `app/dashboard/page.tsx` | Ringkasan: jumlah perangkat online, status MQTT, BPM terakhir, aktivitas terakhir, dan daftar kartu perangkat. Dilindungi izin `viewDashboard`. |
| `app/devices/page.tsx` | Otak halaman perangkat: mode daftar vs monitor (`?key=`), state pengaturan grafik/lead, handler rekam, snapshot, clear buffer, reconnect MQTT, reset perangkat. |
| `app/patients/page.tsx` | Redirect server-side ke `/devices`. |
| `app/reports/page.tsx` | Membungkus `ReportsView` dengan guard `viewReports` dan `AppShell`. |
| `app/users/page.tsx` | Membungkus `UsersView` dengan guard `manageUsers` dan `AppShell`. |

### 8.3 `app/api/` — Route Handlers (server)

| File | Penjelasan |
| --- | --- |
| `app/api/me/route.ts` | `GET` profil user sendiri via Admin SDK agar tidak bergantung pada handshake RTDB client; mengembalikan 404 bila profil tidak ada. |
| `app/api/users/route.ts` | `POST` membuat user Firebase Auth + profil RTDB; hanya master aktif; validasi nama/email/password/role. |
| `app/api/users/[uid]/route.ts` | `PATCH` mengubah nama/role/status user; mencegah perubahan berbahaya pada akun sendiri/master terakhir; menonaktifkan akun Auth bila status `inactive`. |
| `app/api/devices/[deviceId]/assignment/route.ts` | `PUT` menyimpan assignment pasien (validasi patientId, nama, umur, gender) dan `DELETE` menghapusnya; hanya izin `manageAssignments`; menolak saat perangkat sedang merekam. |
| `app/api/records/[recordId]/route.ts` | `DELETE` rekaman; menghapus subtree `data` per batch (20.000 child) memakai REST Admin token, dengan batas ukuran dan durasi; hanya master. |
| `app/api/records/[recordId]/interpretation/route.ts` | `PATCH` menyimpan interpretasi (maks. 1000 karakter) beserta identitas/role/waktu; hanya `editInterpretation`. |

### 8.4 `components/auth/`

| File | Penjelasan |
| --- | --- |
| `AccessDenied.tsx` | Tampilan 403 sederhana ketika pengguna tidak punya izin. |
| `ProtectedPage.tsx` | Guard halaman: menunggu auth selesai, redirect ke login bila tanpa user, menampilkan loading/error, dan `AccessDenied` bila izin kurang. |

### 8.5 `components/common/`

| File | Penjelasan |
| --- | --- |
| `MedicalCard.tsx` | Kartu panel konsisten (judul, aksi opsional, border, shadow) dengan warna tema. |
| `StatusBadge.tsx` | Badge status dengan lima tone (green/yellow/red/gray/blue). |
| `ThemeToggle.tsx` | Tombol ganti tema terang/gelap; menunggu mount untuk menghindari hydration mismatch. |

### 8.6 `components/dashboard/`

| File | Penjelasan |
| --- | --- |
| `DeviceListView.tsx` | Daftar kartu perangkat: status online/offline, assignment pasien, tombol buka monitor dan assignment. |
| `DeviceMonitorView.tsx` | Susunan monitor: info pasien, status perangkat, kontrol rekaman, pengaturan grafik, logger data, dan canvas ECG per lead + BPM. |

### 8.7 `components/device/`

| File | Penjelasan |
| --- | --- |
| `AssignmentModal.tsx` | Modal tambah/ubah/hapus assignment pasien; validasi patientId, umur, gender, dokter; memanggil API assignment. Memakai `useDialogFocus`. |
| `DeviceStatus.tsx` | Kartu status perangkat: online/offline berbasis `lastSeen` + ambang 10 detik, status MQTT, sample rate, uptime, streaming. |

### 8.8 `components/ecg/`

| File | Penjelasan |
| --- | --- |
| `buffer/CircularBuffer.ts` | Kelas buffer sirkular generik: `push`, `pushChunk`, `clear`, `reset`, `snapshot` berurutan. |
| `ChartSettings.tsx` | Kontrol tampilan: kecepatan kertas/jendela waktu, sensitivitas, auto-scale, freeze, grid, dan visibilitas lead. |
| `ECGCanvas.tsx` | Renderer canvas: grid gaya ECG, sumbu X (waktu dinding `HH:mm:ss` bila epoch, selain itu detik relatif), sumbu Y mV, auto-scale, sensitivitas, freeze, panning drag + double-click reset, responsif DPR, dan empty state. |

### 8.9 `components/layout/`

| File | Penjelasan |
| --- | --- |
| `AppShell.tsx` | Kerangka aplikasi: sidebar navigasi berbasis izin, indikator MQTT, toggle tema, logout, dan auto-logout 15 menit tanpa aktivitas (kecuali sedang merekam). |

### 8.10 `components/patient/`

| File | Penjelasan |
| --- | --- |
| `PatientInfo.tsx` | Kartu informasi pasien (ID, device, umur, gender) + badge BPM dengan warna tone. |

### 8.11 `components/provider/`

| File | Penjelasan |
| --- | --- |
| `AuthProvider.tsx` | Context autentikasi: memantau `onIdTokenChanged`, memuat profil via `/api/me`, memetakan role → izin, menangani status nonaktif dan error. |
| `ThemeProvider.tsx` | Pembungkus `next-themes` dengan mode class, default gelap, tanpa system. |

### 8.12 `components/realtime/`

| File | Penjelasan |
| --- | --- |
| `MQTTProvider.tsx` | Context yang menjalankan `useMQTT` hanya saat user login dan membagikan state realtime ke seluruh aplikasi. |

### 8.13 `components/recording/`

| File | Penjelasan |
| --- | --- |
| `ControlPanel.tsx` | Tombol mulai/stop rekaman, snapshot, clear buffer, reconnect MQTT, dan reset perangkat; menghormati izin dan status assignment. |
| `DataLogger.tsx` | Tabel rekaman per perangkat: filter, sorting, unduh CSV, hapus, serta status loading/error. |

### 8.14 `components/reports/`

| File | Penjelasan |
| --- | --- |
| `ReportsView.tsx` | Halaman laporan: pencarian, filter tanggal, sorting, tabel, modal detail, tab analisis, dan hapus rekaman sesuai izin. |
| `ReportsToolbar.tsx` | Toolbar laporan: jumlah laporan, pencarian, filter (`all/today/last7/last30`), dan urutan. |
| `ReportsTable.tsx` | Tabel riwayat rekaman dan empty state. |
| `ReportRow.tsx` | Satu baris laporan: device, pasien, waktu, durasi, jumlah sampel, aksi lihat/hapus. |
| `ReportDetailModal.tsx` | Modal detail rekaman: metadata, waveform, unduh CSV, hapus, dan navigasi ke analisis; memakai focus trap. |
| `AnalysisTab.tsx` | Analisis rekaman: memuat data, menghitung statistik per lead & estimasi BPM, menampilkan metrik, waveform, dan editor interpretasi (simpan via API). |

### 8.15 `components/users/`

| File | Penjelasan |
| --- | --- |
| `UsersView.tsx` | Halaman manajemen user: langganan daftar, buka dialog create/edit, update, dan nonaktifkan akun. |
| `UserTable.tsx` | Tabel user: nama, email, role, status, waktu, aksi edit/nonaktifkan. |
| `UserDialog.tsx` | Dialog create/edit user dengan validasi dan focus trap; mengirim payload sesuai mode. |

### 8.16 `constants/`

| File | Penjelasan |
| --- | --- |
| `device.ts` | `DEVICE_OFFLINE_THRESHOLD_MS = 10000` dan label status perangkat. |
| `ecg.ts` | Sample rate default (≈853.33 Hz), interval, jendela default 5 detik, `ADC_CENTER`/`ADC_HALF_RANGE`, daftar lead, visibilitas default, opsi sensitivitas, dan kecepatan kertas. |
| `mqtt.ts` | URL broker & kredensial dari env, topik ECG/status/command, batas payload, jumlah perangkat terlacak, dan flag reset. |

### 8.17 `hooks/`

| File | Penjelasan |
| --- | --- |
| `useAuth.ts` | Re-export `AuthProvider`, `useAuth`, dan tipe terkait. |
| `useDevices.ts` | Langganan daftar perangkat realtime + state loading/error. |
| `useDialogFocus.ts` | Fokus otomatis, trap Tab, tutup dengan Escape, dan restore fokus untuk modal. |
| `useMQTT.ts` | Inti realtime: koneksi MQTT, buffer per perangkat, deteksi reboot/drop, BPM, status perangkat, dan lifecycle flush rekaman ke RTDB. |
| `useRecording.ts` | `useRecordingStatus` (status rekaman perangkat) dan `useRecordings` (daftar rekaman + delete/get data). |
| `useReports.ts` | Langganan semua rekaman dengan pagination (`limit`), retry, dan state loading. |

### 8.18 `lib/`

| File | Penjelasan |
| --- | --- |
| `firebase.ts` | Inisialisasi Firebase Web SDK (Auth + RTDB) dari env `NEXT_PUBLIC_*`. |
| `firebase-admin.ts` | Inisialisasi Firebase Admin dari service account; memvalidasi env dan mengganti `\n` pada private key. |
| `permissions.ts` | Definisi role, seluruh `PermissionKey`, matriks izin doctor/nurse/master, helper `hasPermission`/`getPermissions`, dan item navigasi. |
| `server-auth.ts` | Verifikasi Bearer ID token, pengecekan user aktif di RTDB, pemeriksaan izin, dan helper respons 401/403. |

### 8.19 `services/`

| File | Penjelasan |
| --- | --- |
| `device.service.ts` | Normalisasi data perangkat (termasuk kompatibilitas field lama), langganan `devices`, serta simpan/hapus assignment via API. |
| `user.service.ts` | Langganan daftar user, update via API, dan nonaktifkan user via API. |
| `mqtt-parser.ts` | Validasi topik/payload ECG & status, normalisasi epoch/interval, dan pembuatan event `ecg`/`status`/`invalid`. |
| `mqtt.service.ts` | Transport MQTT browser (WSS), QoS 0, reconnect, penanganan ACL ditolak, dan publish reset opsional. |
| `recording.service.ts` | CRUD rekaman: session, append chunk, finish, snapshot, delete, interpretasi, get data, dan langganan metadata. |

### 8.20 `types/`

| File | Penjelasan |
| --- | --- |
| `device.ts` | Tipe telemetri, kartu perangkat, dan bentuk data mentah perangkat. |
| `ecg.ts` | Tipe lead, sensitivitas, titik sampel, seri, paket terparse, dan pengaturan grafik. |
| `mqtt.ts` | State koneksi, status perangkat, event pesan, dan opsi service MQTT. |
| `patient.ts` | Profil pasien (ID, nama, umur, gender, dan field opsional). |

### 8.21 `utils/`

| File | Penjelasan |
| --- | --- |
| `csv.ts` | Konversi data rekaman (chunk per timestamp) menjadi CSV per sampel dan utilitas unduh file. |
| `ecg.ts` | Konversi angka aman, normalisasi epoch (detik → ms), normalisasi nilai ECG, dan tone warna BPM. |
| `ecgAnalysis.ts` | Statistik per lead (min/max/avg/count), deteksi puncak R, dan estimasi BPM. |
| `ecgRecord.ts` | Rekonstruksi timestamp per sampel dari `startMillis` + interval chunk tersimpan. |
| `patient.ts` | Pola/validasi dan normalisasi `patientId`. |
| `time.ts` | Format tanggal/waktu (`id-ID`) dan durasi. |

### 8.22 `public/`

| File | Penjelasan |
| --- | --- |
| `logo.jpg` | Logo aplikasi; dipakai sebagai favicon di metadata. |
| `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` | Aset SVG bawaan template Next.js (tidak dipakai di UI utama). |

### 8.23 `pengujian-kom/`

| File | Penjelasan |
| --- | --- |
| `PENGUJIAN.py` | Alat GUI Tkinter untuk pengujian telemetri: koneksi MQTT, uji NTP, tampilan paket, analisis sinyal, impor XLSX/CSV, dan ekspor. Memuat konfigurasi dari `pengujian-kom/.env` dengan variabel `ECG_MQTT_*`. |
| `.env` | Konfigurasi broker/topik/kredensial untuk alat pengujian Python. Berisi kredensial; jangan dibagikan. |

> Catatan: tidak ada file firmware `.ino` di dalam repository ini. Kontrak MQTT
> untuk perangkat dijelaskan pada bagian 4 agar firmware eksternal dapat
> disesuaikan.

---

## 9. Konfigurasi Environment (nama variabel saja)

`.env.local`:

- Firebase Web: `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`,
  `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`,
  `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`,
  `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`, `NEXT_PUBLIC_FIREBASE_DB_URL`.
- Firebase Admin: `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`,
  `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
- MQTT: `NEXT_PUBLIC_MQTT_BROKER_URL` (fallback `NEXT_PUBLIC_MQTT_BROKER`),
  `NEXT_PUBLIC_MQTT_SUBSCRIBE_USERNAME`, `NEXT_PUBLIC_MQTT_SUBSCRIBE_PASSWORD`,
  `NEXT_PUBLIC_MQTT_PUBLISH_USERNAME`, `NEXT_PUBLIC_MQTT_PUBLISH_PASSWORD`,
  `NEXT_PUBLIC_MQTT_RESET_PUBLISH_ENABLED`.

Catatan penting:

- Variabel `NEXT_PUBLIC_*` di-*inline* saat build. Mengubahnya memerlukan build
  dan deploy ulang.
- Kredensial browser dapat dilihat pengguna; **ACL broker** adalah batas
  keamanan. Jangan memakai kredensial ESP32/admin di `NEXT_PUBLIC_*`.
- `FIREBASE_PRIVATE_KEY` disimpan dengan `\n` dan diubah kembali oleh aplikasi.

---

## 10. Status Pengujian & Risiko

Sudah diverifikasi:

- `tsc`, `lint`, dan `build` lulus setelah perbaikan audit #1–#9.
- Label waktu sumbu X berfungsi (epoch → `HH:mm:ss`, selain itu detik relatif).
- Matriks izin nurse diperbarui dan konsisten.

Belum/tidak dapat diverifikasi dari sisi kode:

- `database.rules.json` belum dikonfirmasi ter-deploy; harus dideploy manual.
- Integrasi MQTT end-to-end memerlukan ACL subscribe yang benar, paket masuk
  nyata dengan `deviceId`/`chunkSeq` yang cocok, dan ground truth CRC dari
  perangkat. Pesan keluar ke `test/postman` atau `granted qos: 128` bukan bukti
  data diterima.
- Perangkat hanya muncul di daftar bila node `devices/{deviceId}` sudah ada
  (dibuat lewat assignment/seed), karena daftar perangkat bersumber dari RTDB,
  bukan dari MQTT.
- Hapus rekaman besar belum diuji end-to-end.
- Bug audit #10–#50 masih tertunda.
- `npm audit --omit=dev` melaporkan 12 advisory; perbaikan memerlukan upgrade
  mayor yang berisiko.

Risiko utama:

- Kebocoran kredensial bila `NEXT_PUBLIC_*` diisi akun broker berhak luas.
- Rules yang tidak sesuai file lokal dapat membuka/menutup akses tak terduga.
- Rekaman besar dapat membebani RTDB dan proses delete.
- Ketergantungan pada satu broker/WSS; kegagalan TLS/ACL membuat dashboard
  tampak "offline" walau perangkat aktif.

---

## 11. Checklist Deploy

1. Isi `.env.local` (lokal) dan environment Vercel dengan nilai yang benar.
2. Pastikan Firebase Auth (Email/Password) dan RTDB aktif.
3. Tinjau lalu deploy `database.rules.json` secara manual.
4. Pastikan akun subscriber broker hanya boleh subscribe ke
   `ECG_TA/ecg/+/realtime` dan `ECG_TA/devices/+/status`.
5. Pastikan akun publisher reset (jika dipakai) hanya boleh publish ke
   `devices/+/commands`, dan flag reset diaktifkan secara sadar.
6. Seed `users/{uid}` dengan role/status yang benar untuk akun pertama.
7. Buat node `devices/{deviceId}` sebelum mengharapkan perangkat muncul.
8. Jalankan `npm run lint`, `npm run build`, lalu deploy.
9. Uji end-to-end: login → MQTT connected → paket masuk → grafik bergerak →
   rekam → stop → laporan → unduh/hapus sesuai role.

---

## 12. Ringkasan Akhir

ECG Telemetry Dashboard adalah aplikasi Next.js yang memisahkan dengan rapi
antara tampilan realtime, layanan data, dan operasi administratif server.
Kekuatan utamanya adalah alur MQTT → buffer → canvas yang ringan, model izin
tiga role yang eksplisit, serta penggunaan Admin SDK untuk operasi sensitif.
Hal yang paling menentukan keamanan dan keberhasilan operasional bukanlah kode
UI, melainkan **kebenaran Firebase Rules**, **ACL broker MQTT**, dan
**konsistensi format payload perangkat**. Ketiganya harus diverifikasi di
lingkungan nyata sebelum sistem dinyatakan siap produksi.
