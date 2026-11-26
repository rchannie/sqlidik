# Panduan Deploy SQLidik

Semua bagian memakai paket gratis dan tidak butuh kartu kredit:

| Bagian | Layanan | Isi |
|---|---|---|
| Basis data | **Supabase** (Free) | PostgreSQL untuk akun, kelas, progres, dan kasus guru |
| Server | **Vercel** (Hobby), project `sqlidik-api` | FastAPI dari folder `backend` |
| Versi web | **Vercel** (Hobby), project `sqlidik` | Expo web dari folder `app` |
| Aplikasi Android | **EAS Build** (Free) | File APK dari folder `app` |

```
Versi web  ──> https://sqlidik.vercel.app ──(/api/...)──┐
Aplikasi Android ──────────────────────────────────────>├──> sqlidik-api.vercel.app (FastAPI) ──> Supabase (PostgreSQL)
```

Versi web memanggil `/api` di alamatnya sendiri, lalu Vercel meneruskannya ke project API. Aplikasi Android memanggil alamat API secara langsung.

Server hanya dibutuhkan untuk akun, sinkron progres, dan Mode Kelas. Tanpa server pun game tetap bisa dimainkan lewat tombol **MAIN OFFLINE** (lihat bagian [Mode offline dan online](#mode-offline-dan-online)).

Urutannya: GitHub, Supabase, API di Vercel, web di Vercel, lalu APK.

---

## 1. Unggah proyek ke GitHub

```bash
cd C:\laragon\www\sqlidik
git init
git add .
git commit -m "SQLidik versi 1.0"
```

Buat repository di github.com (boleh private), lalu jalankan perintah `git remote add origin ...` dan `git push -u origin main` yang ditampilkan GitHub. File `.gitignore` sudah mengatur supaya `node_modules`, hasil build, dan file `.env` tidak ikut terunggah.

Tambahkan anggota kelompok sebagai collaborator supaya semua bisa ikut mengerjakan.

## 2. Basis data di Supabase

Supabase gratis hanya boleh 2 project aktif, jadi pakai akun anggota yang slotnya masih kosong (misalnya Hanif sebagai penanggung jawab backend).

1. Di [supabase.com](https://supabase.com), buat project baru dengan region **Southeast Asia (Singapore)**.
2. Buat *Database Password* dan catat. Pakai huruf dan angka saja supaya tidak perlu diubah formatnya.
3. Setelah project siap, klik **Connect**, lalu pilih **Transaction pooler**. Salin alamatnya, bentuknya seperti:
   ```
   postgresql://postgres.abcdefgh:[PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres
   ```
   Ganti `[PASSWORD]` dengan password tadi.
   - Pakai **Transaction pooler** (port 6543) karena server di Vercel membuka koneksi singkat untuk setiap permintaan.
   - **Jangan pakai Direct connection**. Alamat itu hanya lewat IPv6 dan biasanya tidak bisa dijangkau dari server serverless seperti Vercel.

Tabel dibuat otomatis oleh server saat pertama kali jalan. Server juga menyalakan Row Level Security di semua tabel, supaya data tidak bisa dibaca lewat API publik Supabase.

Project Supabase gratis dijeda kalau seminggu tidak ada aktivitas. Server sudah mengatasinya dengan jadwal harian (lihat langkah 3), tetapi tetap cek dashboard sebelum presentasi atau uji coba di kelas. Kalau terlanjur dijeda, buka project di dashboard lalu klik **Restore project**.

## 3. Server (API) di Vercel

1. Di [vercel.com](https://vercel.com), masuk dengan akun GitHub, lalu pilih **Add New > Project** dan import repository SQLidik.
2. Atur project:
   - **Project Name**: `sqlidik-api`
   - **Root Directory**: `backend`
   - **Framework Preset**: FastAPI (biasanya terdeteksi sendiri)
3. Buka **Environment Variables**, lalu isi:

   | Variabel | Isi |
   |---|---|
   | `DATABASE_URL` | Alamat Transaction pooler dari Supabase. **Wajib** |
   | `JWT_SECRET` | Teks acak yang panjang, misalnya hasil `python -c "import secrets; print(secrets.token_urlsafe(48))"`. **Wajib** |
   | `KODE_DAFTAR_GURU` | Kode untuk guru yang mendaftar, misalnya `sqlidik-guru-2026`. Kosongkan untuk menutup pendaftaran guru |
   | `CRON_SECRET` | Opsional. Teks acak, supaya `/api/jaga` hanya bisa dipanggil jadwal Vercel |

4. Klik **Deploy**. Setelah selesai, catat alamatnya di **Settings > Domains**, misalnya `https://sqlidik-api.vercel.app`.
5. Cek dengan membuka `https://ALAMAT-API/api/info`. Jika muncul `{"nama":"SQLidik",...}`, server sudah jalan.

Yang sudah diatur di folder `backend` sehingga tidak perlu diubah:

- `pyproject.toml` memberi tahu Vercel bahwa servernya ada di `main.py`, dan Python yang dipakai versi 3.13.
- `vercel.json` menjalankan server di region Singapura (dekat dengan Supabase) dan memanggil `/api/jaga` setiap hari pukul 08.00 WIB. Panggilan ini membaca basis data sekali supaya Supabase tidak menganggap project-nya sepi. Paket Hobby hanya boleh jadwal sekali sehari dan waktunya bisa meleset sampai satu jam, tetapi itu sudah cukup.
- `.vercelignore` membuang folder `tests` dan file lokal dari deploy.

Catatan:

- Kalau `DATABASE_URL` atau `JWT_SECRET` belum diisi, server sengaja menolak jalan dan menulis alasannya di **Logs**. Tanpa `JWT_SECRET` yang tetap, siswa akan terus terlempar keluar karena Vercel bisa menjalankan beberapa salinan server sekaligus.
- Setiap kali mengubah Environment Variables, buka **Deployments**, lalu pilih **Redeploy** pada deploy terakhir supaya nilainya terpakai.
- Permintaan pertama setelah server lama tidak dipakai butuh beberapa detik. Aplikasi menunggu sampai 40 detik sebelum menyatakan gagal, dan progres tetap aman di HP selama menunggu.
- Jadwal di `vercel.json` hanya berjalan di deploy Production. Riwayatnya bisa dilihat di **Settings > Cron Jobs**.

## 4. Versi web di Vercel

1. Buka `app/vercel.json`, ganti `GANTI-DENGAN-ALAMAT-API` dengan alamat API tanpa `https://`. Contoh:
   ```json
   { "source": "/api/:path*", "destination": "https://sqlidik-api.vercel.app/api/:path*" }
   ```
   Commit dan push perubahan ini.
2. Di Vercel, pilih **Add New > Project** dan import repository SQLidik **sekali lagi** (satu repository boleh dipakai beberapa project).
3. Atur project:
   - **Project Name**: `sqlidik`
   - **Root Directory**: `app`
   - Perintah build dan folder hasil sudah diatur di `app/vercel.json`.
4. Klik **Deploy**.

Pengguna iPhone bisa memakai versi web ini. Buka di Safari, lalu pilih **Share > Add to Home Screen** supaya muncul seperti aplikasi.

## 5. APK Android dengan EAS Build

1. Buka `app/eas.json`, ganti kedua `https://GANTI-DENGAN-ALAMAT-API` dengan alamat API lengkap (dengan `https://`).
2. Buat akun gratis di [expo.dev](https://expo.dev), lalu di folder `app` jalankan:
   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest build -p android --profile preview
   ```
   Perintah login meminta username dan password Expo langsung di terminal. Saat build pertama kali, EAS akan menanyakan pembuatan project dan keystore. Jawab **Yes** untuk semuanya.
3. Setelah build selesai (biasanya 10 sampai 20 menit, kadang lebih lama karena antrian paket gratis), EAS memberikan tautan untuk mengunduh APK. Bagikan tautan itu ke siswa, atau pindai kode QR-nya dari HP.

Kalau alamat server berubah, ubah `eas.json` lalu build ulang. Siswa juga bisa mengganti alamat server dari tombol **Pengaturan** di layar judul.

Build iOS untuk dipasang di iPhone butuh akun Apple Developer yang berbayar, jadi untuk iPhone pakai versi web (langkah 4) atau Expo Go saat pengembangan.

## Mode offline dan online

Di layar judul ada tiga pilihan:

| Pilihan | Akun | Progres disimpan di | Mode Kelas |
|---|---|---|---|
| **MULAI PENYELIDIKAN** (daftar) | Ya | HP dan server | Bisa |
| **SUDAH PUNYA AKUN** (masuk) | Ya | HP dan server | Bisa |
| **MAIN OFFLINE** | Tidak | HP saja | Tidak |

- **Main offline** tidak memanggil server sama sekali. Semua kasus, Kasus Harian, Ruang Arsip, tes penempatan, XP, koin, streak, dan lencana tetap jalan. Tab **Kelas** dan papan peringkat Kasus Harian menjelaskan bahwa fitur itu butuh akun.
- Pemain offline bisa daftar atau masuk kapan saja lewat **SIMPAN PROGRES KE AKUN** di layar judul, tab **Kelas**, atau tab **Profil**. Progres offline digabung ke akun siswa itu (diambil nilai terbaik), lalu dikirim ke server. Setelah dipindah, data offline di HP dihapus supaya tidak tergabung dua kali.
- Pemain yang keluar dari sesi offline bisa melanjutkannya lewat **LANJUT OFFLINE** di layar judul.
- Pemain yang punya akun juga tetap bisa main saat internet mati. Progresnya disimpan di HP dulu, lalu dikirim saat online lagi.

## Memeriksa setelah deploy

1. Buka versi web, daftar sebagai guru dengan kode `KODE_DAFTAR_GURU`, lalu buat kelas.
2. Di HP, pasang APK, pilih **MAIN OFFLINE**, lalu mainkan satu kasus.
3. Masih di HP, buka tab **Kelas**, pilih **DAFTAR AKUN**, lalu daftar dengan kode kelas tadi. Kasus yang tadi dimainkan offline harus tetap selesai.
4. Kembali ke dasbor kelas di web. Siswa tadi harus muncul lengkap dengan kasus yang selesai dan riwayat query-nya.
5. Buka `https://ALAMAT-API/api/jaga`. Jika muncul `{"ok":true}` (atau 401 kalau `CRON_SECRET` diisi), jadwal penjaga Supabase sudah siap.
