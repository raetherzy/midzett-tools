# Midzett Tools

Dashboard web untuk menjalankan dan memantau otomasi bot OwO di Discord dari server — hunt, battle, quest, daily, pray, auto-open, auto-sell, dan gambling (coinflip / slots / blackjack) dengan beberapa strategi taruhan. Semua sesi berjalan di proses Node, jadi browser tidak perlu dibiarkan terbuka.

## Fitur

- **Multi akun** — setiap akun punya token Discord, channel, konfigurasi, statistik, dan sesi sendiri. Token disimpan terenkripsi AES-256-GCM.
- **Automasi grinding** — hunt, battle, ping OwO, daily, pray & curse, quest checker (dengan auto-checklist), auto-open crate/lootbox, auto-sell, gem, huntbot, cookie, dan command tambahan buatan sendiri.
- **Gambling** — coinflip, slots, dan blackjack. Strategi: flat, martingale, d'Alembert, Fibonacci, dan persentase saldo. Ada stop-loss, take-profit, batas ronde, serta ladder per game. Blackjack dimainkan lewat reaksi 👊 (hit) / 🛑 (stand) memakai tabel basic strategy dari embed.
- **Dashboard** — saldo, hunt, battle, win rate, net gambling, grafik cash, kurva net profit, rarity hunt, event terakhir, dan feed log live via WebSocket.
- **Captcha** — otomasi otomatis berhenti saat OwO meminta verifikasi; modal di dashboard menampilkan tantangan, link, dan kolom jawaban. Jawaban bisa dikirim langsung atau ditandai selesai.
- **Editor konfigurasi** — semua pengaturan bisa diubah dari UI dan langsung berlaku tanpa restart sesi. Template command bisa disesuaikan di tab Advanced.
- **Log** — riwayat tersimpan di SQLite, filter per level, pencarian, mode follow, dan tombol salin.
- **Keamanan** — login scrypt + JWT HttpOnly cookie, rate limit, dan opsi menutup registrasi.

## Kebutuhan

- Node.js **24** (memakai `node:sqlite`)
- npm 10+
- Akun Discord yang bisa mengirim pesan di channel target

## Instalasi

```bash
npm install
npm run build
npm start
```

Buka `http://localhost:8787`, daftar akun operator pertama, lalu tambahkan akun Discord.

### Mode development

```bash
npm run dev
```

- API + WebSocket: `http://localhost:8787`
- UI Vite: `http://localhost:5173` (proxy `/api` dan `/ws` ke server)

### Hosting frontend di Vercel, backend di laptop

`vercel.json` menyiapkan Vercel untuk membangun dan menyajikan frontend saja. Runner OwO, API, SQLite, dan WebSocket tetap berjalan di proses Node pada laptop; proses itu harus aktif dan terhubung ke internet agar dashboard bisa mengontrolnya.

#### Publikasikan frontend

1. Push proyek ke repository GitHub, lalu di Vercel pilih **Add New → Project** dan impor repository itu. Biarkan **Root Directory** di root repository; perintah build dan folder output sudah ditentukan di `vercel.json`.
2. Deploy sekali untuk mendapatkan URL production, misalnya `https://midzett-tools.vercel.app`. Pada deploy pertama dashboard belum terhubung ke API.

#### Hubungkan backend laptop untuk uji coba

1. Salin `.env.example` menjadi `.env`. Isi `HOST=0.0.0.0`, `PORT=8787`, `WEB_ORIGIN=https://midzett-tools.vercel.app` (pakai URL Vercel Anda yang persis), `SECURE_COOKIES=true`, dan `ALLOW_REGISTER=true`.
2. Di terminal pada folder proyek jalankan `npm install`, lalu `npm start`. Biarkan terminal dan laptop tetap aktif. Server membuat `data/`, database SQLite, serta kunci enkripsi otomatis.
3. Pasang `cloudflared` untuk Windows dari [halaman unduhan resmi Cloudflare](https://developers.cloudflare.com/tunnel/downloads/). Buka terminal kedua dan jalankan `cloudflared tunnel --url http://localhost:8787`.
4. Salin URL HTTPS `https://....trycloudflare.com` yang muncul. URL ini adalah backend publik sementara; tunnel hanya hidup selama proses `cloudflared` berjalan dan hostname biasanya berubah saat proses dimulai ulang.
5. Di Vercel buka **Project → Settings → Environment Variables**, tambahkan `VITE_API_BASE_URL` dengan URL tunnel tadi (tanpa slash atau `/api` di belakang). Simpan, lalu redeploy agar nilai build-time masuk ke frontend.
6. Buka URL Vercel, daftar akun operator, tambahkan akun Discord, dan mulai runner. Untuk alamat tunnel atau hostname Vercel yang berubah, sesuaikan `VITE_API_BASE_URL`/`WEB_ORIGIN` lalu redeploy atau restart backend.

`WEB_ORIGIN` harus sama persis dengan origin dashboard agar API mengizinkan login lintas origin. Cookie lintas origin dapat dibatasi oleh privasi browser; untuk uji coba buka dashboard dan backend melalui HTTPS. Quick Tunnel ditujukan untuk testing, tidak memberi jaminan uptime, dan alamatnya dapat diakses siapa pun yang mengetahuinya. Untuk penggunaan stabil, siapkan Cloudflare Tunnel bernama dengan domain sendiri. Preview deployment Vercel dengan hostname berbeda tidak diizinkan kecuali `WEB_ORIGIN` backend dikonfigurasi untuk hostname itu.

Untuk uji lokal, biarkan `VITE_API_BASE_URL` kosong; Vite tetap memakai proxy `/api` dan `/ws` ke `localhost:8787`.

### Menjalankan dari VS Code

Folder `midzett-tools` sudah dilengkapi konfigurasi `.vscode/`, jadi tidak perlu mengetik perintah tiap kali.

1. **File → Open Folder** → pilih `midzett-tools`.
2. Sekali saja: buka terminal VS Code dan jalankan `npm install` (atau **Terminal → Run Task → build**).
3. **Terminal → Run Task**:
   - `dev` — API + UI development (default `Ctrl+Shift+B`)
   - `start` — server produksi di `http://localhost:8787` (jalankan `build` dulu)
   - `typecheck`, `engine check`, `smoke test` — pemeriksaan
4. Debug server: tekan **F5** lalu pilih **Server (tsx)** atau **Server (tsx, development)**.

Jika PowerShell memblokir `npm.ps1`, gunakan task di atas (semuanya lewat `cmd`) atau ganti terminal profile ke **Command Prompt**.

### Alur revisi

VS Code adalah editor, bukan agent — perubahan otomatis tetap dikerjakan OpenCode. Ada dua cara yang sama-sama memakai folder yang sama:

- **OpenCode Desktop + VS Code berdampingan (paling sederhana).** Biarkan sesi OpenCode seperti sekarang, buka folder yang sama di VS Code. Setiap file yang diubah agent langsung terlihat di editor; perubahan manual Anda di VS Code juga langsung terbaca agent.
- **OpenCode di terminal VS Code.** Install CLI OpenCode, lalu jalankan `opencode` di terminal terpadu. Ekstensi OpenCode di marketplace (dokumentasi V1) menambahkan `Ctrl+Esc`, tetapi tetap memerlukan CLI yang terpasang. Dokumentasi V2 saat ini menyediakan CLI, Desktop, dan Web.

Tidak ada konflik antara keduanya: selama server dev tidak dijalankan dua kali, keduanya bisa dipakai bergantian.

### Perintah lain

```bash
npm run typecheck     # TypeScript server + web
npm run check:engine  # tes parser OwO & matematika taruhan
npm run smoke         # smoke test REST + WebSocket ke server yang sedang jalan
```

## Konfigurasi

Salin `.env.example` menjadi `.env` bila perlu. Semua variabel opsional; tanpa `.env`, kunci enkripsi dan JWT dibuat otomatis di `data/` saat pertama kali dijalankan.

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `8787` | Port HTTP |
| `HOST` | `0.0.0.0` | Alamat bind |
| `WEB_ORIGIN` | kosong | Origin frontend yang diizinkan untuk API dan login lintas origin |
| `SECURE_COOKIES` | `false` | Set `true` untuk cookie Secure/SameSite=None saat API diakses lewat HTTPS lintas origin |
| `ALLOW_REGISTER` | `true` | `false` menutup pendaftaran baru |
| `MASTER_KEY` | dibuat otomatis | Kunci enkripsi token |
| `JWT_SECRET` | dibuat otomatis | Kunci tanda tangan sesi |
| `SESSION_DAYS` | `30` | Umur cookie sesi |
| `LOG_RETENTION_DAYS` | `14` | Retensi log |
| `SNAPSHOT_RETENTION_DAYS` | `30` | Retensi snapshot grafik |
| `OWO_BOT_ID` | `408785106942164992` | ID bot OwO |
| `MIDZETT_DATA_DIR` | `./data` | Lokasi database & kunci |

## Menambah akun

1. Aktifkan **Developer Mode** di Discord (Settings → Advanced).
2. Klik kanan channel tempat OwO menerima command → **Copy Channel ID**.
3. Ambil token akun dari penyimpanan token client / DevTools (`localStorage` → `token`).
4. Di halaman **Accounts**, klik **Add account**, isi nama, token, dan channel ID.
   - Biarkan **Start runner immediately** aktif agar sesi langsung terhubung.
   - **Skip token verification** hanya dipakai bila API Discord tidak bisa dijangkau; login tetap dicoba saat runner start.
5. Buka **Automation** dan **Gambling** untuk mengatur perilaku, lalu **Save & apply**.

Untuk blackjack, akun perlu izin **Add Reactions** di channel. Aktifkan juga notifikasi **Message Content** agar runner bisa membaca balasan OwO.

## Struktur proyek

```
midzett-tools/
├─ server/
│  ├─ src/
│  │  ├─ engine/        # parser OwO, strategi taruhan, humanizer, sesi, runner
│  │  ├─ http/          # REST: auth, accounts, config, stats, kontrol, captcha
│  │  ├─ realtime/      # WebSocket hub (status, stats, log, captcha)
│  │  ├─ crypto.ts      # AES-256-GCM, scrypt, JWT
│  │  ├─ db.ts          # node:sqlite (users, accounts, snapshots, logs)
│  │  └─ types.ts       # skema AccountConfig + normalisasi
│  └─ scripts/          # smoke test & engine check
├─ web/
│  └─ src/              # React 18 + Vite, tanpa framework UI eksternal
└─ data/                # SQLite, master.key, jwt.key (dibuat otomatis)
```

## API singkat

| Method | Path | Fungsi |
| --- | --- | --- |
| `POST` | `/api/auth/register` · `/api/auth/login` · `/api/auth/logout` | Sesi operator |
| `GET` | `/api/auth/me` · `/api/health` | Profil & status instance |
| `GET/POST` | `/api/accounts` | Daftar / tambah akun |
| `PATCH/DELETE` | `/api/accounts/:id` | Ubah / hapus akun |
| `POST` | `/api/accounts/:id/verify` | Verifikasi token ke Discord |
| `GET/PUT` | `/api/accounts/:id/config` | Baca / simpan konfigurasi |
| `GET` | `/api/accounts/:id/stats?range=1h\|6h\|24h\|7d` | Deret snapshot |
| `GET` | `/api/accounts/:id/logs?limit=400` | Riwayat log |
| `POST` | `/api/accounts/:id/control` | `start` / `stop` / `restart` / `reset-gambling` |
| `POST` | `/api/accounts/:id/command` | Kirim command manual |
| `POST` | `/api/accounts/:id/captcha` | Kirim jawaban / tandai selesai |
| `WS` | `/ws` | Feed status, statistik, log, captcha |

## Catatan teknis

- Database memakai `node:sqlite` dengan mode WAL; tidak ada dependensi native.
- Snapshot statistik ditulis tiap menit dan dipangkas otomatis sesuai retensi.
- Statistik live di-throttle di sisi WebSocket agar UI tidak dibanjiri update.
- Semua waktu cooldown OwO (`<t:...:R>`, "X seconds", "come back in ...") diparse dan dipakai untuk menjadwalkan ulang task.
- Command memakai shortform (`h`, `b`, `cf`, dst.) secara default; template lengkap dapat diubah di **Automation → Advanced**.
