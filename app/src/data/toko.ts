/*
 * Toko data aplikasi: akun, progres, antrian sinkron, dan cache kelas.
 * Progres disimpan di perangkat lebih dulu (supaya bisa main offline), lalu dikirim ke server
 * lewat antrian saat online. Server menggabungkan dengan nilai terbesar, jadi aman dikirim ulang.
 *
 * Ada dua cara bermain:
 * - Akun online: progres disinkronkan ke server dan bisa ikut Mode Kelas.
 * - Main offline (tanpa akun): pemain memakai id 0 dan progres hanya ada di perangkat.
 *   Saat pemain offline mendaftar atau masuk sebagai siswa, progresnya digabung ke akun itu.
 */
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { GalatApi, api, muatAlamatServer } from '../api/klien';
import { BERKAS, Kasus, Konsep, cariKasus } from '../konten';
import { HarianLokal, ProgresLokal, Statistik, berkasTerbuka, hitungStatistik } from '../permainan/aturan';
import { geserTanggal, harianUntuk, tanggalWIB } from '../permainan/waktu';
import { aturPengingat } from './pengingat';
import { bacaJson, hapus, simpanJson } from './simpan';
import { bacaToken, simpanToken } from './token';

export type Pengguna = {
  id: number;
  nama: string;
  email: string;
  peran: 'siswa' | 'guru';
  sekolah: string | null;
  avatar: string;
  penempatan: number | null;
};

export type Riwayat = {
  id: string;
  id_kasus: string | null;
  id_langkah: string | null;
  konsep: string | null;
  teks_query: string;
  hasil_benar: boolean;
  jenis_error: string | null;
  pesan_error: string | null;
  dijalankan_pada: string;
};

export type Tugas = {
  id_tugas: number;
  id_kasus: string;
  judul: string;
  konsep: string;
  tenggat: string;
  selesai: boolean;
  terlambat: boolean;
  lewat_tenggat: boolean;
  bintang: number;
};

export type KelasSiswa = {
  id_kelas: number;
  nama_kelas: string;
  guru: string;
  tugas: Tugas[];
  kasus_guru: { id_kasus: string; judul: string; konsep: string; jumlah_langkah: number }[];
};

export type Simpanan = {
  versi: 1;
  pengguna: Pengguna;
  progres: Record<string, ProgresLokal>;
  harian: Record<string, HarianLokal>;
  hariAktif: Record<string, { pemulihan: boolean }>;
  penempatan: number | null;
  antrian: { progres: string[]; riwayat: Riwayat[]; harian: string[]; hariAktif: string[]; penempatan: boolean };
  latihan: Record<string, { selesai: boolean }>;
  konsepStat: Record<string, { benar: number; salah: number; beruntun: number }>;
  kasusGuru: Record<string, Kasus>;
  kelas: KelasSiswa[] | null;
  lencanaDidapat: Record<string, string>;
  pengingat: { aktif: boolean; jam: number; menit: number };
  kasusTerakhir: string | null;
};

export type Keadaan = {
  siap: boolean;
  token: string | null;
  s: Simpanan | null;
  sinkron: { jalan: boolean; galat: string | null; terakhir: string | null };
  infoServer: { daftar_guru_terbuka: boolean } | null;
  /** Profil main offline yang tersimpan di perangkat, dipakai tombol LANJUT OFFLINE di layar judul. */
  profilOffline: Pengguna | null;
};

/** Id pemain yang main tanpa akun. Akun dari server selalu mulai dari 1. */
export const ID_OFFLINE = 0;
const KUNCI_PROFIL_OFFLINE = 'sqlidik:offline';

let keadaan: Keadaan = { siap: false, token: null, s: null, sinkron: { jalan: false, galat: null, terakhir: null }, infoServer: null, profilOffline: null };
const pendengar = new Set<() => void>();
let jamSimpan: ReturnType<typeof setTimeout> | null = null;

function ubah(fn: (k: Keadaan) => Keadaan) {
  keadaan = fn(keadaan);
  pendengar.forEach((p) => p());
}

function ubahS(fn: (s: Simpanan) => Simpanan) {
  if (!keadaan.s) return;
  const baru = fn(keadaan.s);
  ubah((k) => ({ ...k, s: baru }));
  jadwalkanSimpan();
}

function jadwalkanSimpan() {
  if (jamSimpan) clearTimeout(jamSimpan);
  jamSimpan = setTimeout(() => {
    const s = keadaan.s;
    if (s) simpanJson('sqlidik:data:' + s.pengguna.id, s);
  }, 250);
}

export function useToko<T>(pilih: (k: Keadaan) => T): T {
  return useSyncExternalStore(
    (cb) => {
      pendengar.add(cb);
      return () => pendengar.delete(cb);
    },
    () => pilih(keadaan),
    () => pilih(keadaan),
  );
}

export function ambilKeadaan(): Keadaan {
  return keadaan;
}

/** Benar kalau pemain sedang main tanpa akun. */
export function sedangOffline(s: Simpanan | null | undefined): boolean {
  return !!s && s.pengguna.id === ID_OFFLINE;
}

export function useOffline(): boolean {
  return useToko((k) => sedangOffline(k.s));
}

function idAcak(): string {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function simpananKosong(p: Pengguna): Simpanan {
  return {
    versi: 1, pengguna: p, progres: {}, harian: {}, hariAktif: {}, penempatan: p.penempatan,
    antrian: { progres: [], riwayat: [], harian: [], hariAktif: [], penempatan: false },
    latihan: {}, konsepStat: {}, kasusGuru: {}, kelas: null, lencanaDidapat: {},
    pengingat: { aktif: false, jam: 19, menit: 0 }, kasusTerakhir: null,
  };
}

/* ---------------------------------------------------------------- statistik */

const cacheStat = new WeakMap<Simpanan, Map<string, Statistik>>();

export function statistikDari(s: Simpanan): Statistik {
  const kini = tanggalWIB();
  let m = cacheStat.get(s);
  if (!m) {
    m = new Map();
    cacheStat.set(s, m);
  }
  const ada = m.get(kini);
  if (ada) return ada;
  const st = hitungStatistik(s.progres, s.harian, new Set(Object.keys(s.hariAktif)), kini, s.kasusGuru);
  m.set(kini, st);
  return st;
}

export function useStatistik(): Statistik | null {
  return useToko((k) => (k.s ? statistikDari(k.s) : null));
}

/* ---------------------------------------------------------------- akun */

async function muatSimpanan(p: Pengguna): Promise<Simpanan> {
  const lama = await bacaJson<Simpanan | null>('sqlidik:data:' + p.id, null);
  if (lama && lama.versi === 1) return { ...simpananKosong(p), ...lama, pengguna: p };
  return simpananKosong(p);
}

export async function mulai() {
  await muatAlamatServer();
  const token = await bacaToken();
  const p = await bacaJson<Pengguna | null>('sqlidik:pengguna', null);
  const profilOffline = await bacaJson<Pengguna | null>(KUNCI_PROFIL_OFFLINE, null);
  if (token && p && p.id !== ID_OFFLINE) {
    const s = await muatSimpanan(p);
    ubah((k) => ({ ...k, siap: true, token, s, profilOffline }));
    segarkanAkun();
  } else if (p && p.id === ID_OFFLINE) {
    const s = await muatSimpanan(p);
    ubah((k) => ({ ...k, siap: true, s, profilOffline: p }));
  } else {
    ubah((k) => ({ ...k, siap: true, profilOffline }));
  }
  muatInfoServer();
}

/**
 * Mulai atau lanjutkan main offline. Tanpa isian, profil offline yang tersimpan dipakai lagi.
 * Progres offline sebelumnya (kalau ada) tetap dipakai.
 */
export async function mulaiOffline(isi?: { nama: string; avatar: string }) {
  const lama = keadaan.profilOffline;
  const nama = (isi?.nama ?? lama?.nama ?? '').trim().slice(0, 80);
  if (!nama) throw new Error('Nama belum diisi.');
  const p: Pengguna = {
    id: ID_OFFLINE, nama, email: '', peran: 'siswa', sekolah: null,
    avatar: isi?.avatar ?? lama?.avatar ?? 'pemain_01', penempatan: lama?.penempatan ?? null,
  };
  await simpanToken(null);
  await simpanJson('sqlidik:pengguna', p);
  await simpanJson(KUNCI_PROFIL_OFFLINE, p);
  const s = await muatSimpanan(p);
  ubah((k) => ({ ...k, token: null, s, profilOffline: p, sinkron: { jalan: false, galat: null, terakhir: null } }));
  return s;
}

export async function muatInfoServer() {
  try {
    const info = await api<{ daftar_guru_terbuka: boolean }>('/api/info', { waktuHabis: 30000 });
    ubah((k) => ({ ...k, infoServer: info }));
  } catch {
    // server belum bisa dihubungi
  }
}

async function terimaAkun(token: string, p: Pengguna) {
  // Progres main offline ikut pindah kalau pemain sedang offline lalu masuk sebagai siswa.
  const offline = sedangOffline(keadaan.s) && p.peran === 'siswa' ? keadaan.s : null;
  await simpanToken(token);
  await simpanJson('sqlidik:pengguna', p);
  let s = await muatSimpanan(p);
  if (p.peran === 'siswa') {
    try {
      const data = await api('/api/sinkron', { token });
      s = gabungServer(s, data);
    } catch {
      // dicoba lagi saat sinkron berikutnya
    }
    if (offline) {
      // Simpanan offline yang masih menunggu ditulis tidak perlu lagi, isinya sudah dibawa ke akun.
      if (jamSimpan) clearTimeout(jamSimpan);
      jamSimpan = null;
      s = gabungOffline(s, offline);
      await simpanJson('sqlidik:data:' + p.id, s);
      await hapus('sqlidik:data:' + ID_OFFLINE);
      await hapus(KUNCI_PROFIL_OFFLINE);
    }
    ubah((k) => ({ ...k, token, s, profilOffline: offline ? null : k.profilOffline }));
    sinkron();
    muatKelas().catch(() => {});
  } else {
    ubah((k) => ({ ...k, token, s }));
    muatKasusGuruSendiri().catch(() => {});
  }
}

/** Menggabungkan progres main offline ke simpanan akun, lalu mengantrikan semuanya untuk dikirim. */
export function gabungOffline(akun: Simpanan, off: Simpanan): Simpanan {
  // Server hanya menerima Kasus Harian dan hari bermain 30 hari terakhir.
  const batas = geserTanggal(tanggalWIB(), -30);
  const antrian = { ...akun.antrian };

  const progres = { ...akun.progres };
  for (const [id, p] of Object.entries(off.progres)) {
    progres[id] = gabungProgres(progres[id], p);
    antrian.progres = tambahUnik(antrian.progres, id);
  }

  const harian = { ...akun.harian };
  for (const [tgl, h] of Object.entries(off.harian)) {
    if (!harian[tgl] || h.durasi_detik < harian[tgl].durasi_detik) harian[tgl] = h;
    if (tgl >= batas) antrian.harian = tambahUnik(antrian.harian, tgl);
  }

  const hariAktif = { ...akun.hariAktif };
  for (const [tgl, v] of Object.entries(off.hariAktif)) {
    if (!hariAktif[tgl]) hariAktif[tgl] = v;
    if (tgl >= batas) antrian.hariAktif = tambahUnik(antrian.hariAktif, tgl);
  }

  antrian.riwayat = [...akun.antrian.riwayat, ...off.antrian.riwayat].slice(-800);

  let penempatan = akun.penempatan;
  if (off.penempatan !== null && (penempatan === null || off.penempatan > penempatan)) {
    penempatan = off.penempatan;
    antrian.penempatan = true;
  }

  const konsepStat = { ...akun.konsepStat };
  for (const [k, v] of Object.entries(off.konsepStat)) {
    const a = konsepStat[k];
    konsepStat[k] = a ? { benar: a.benar + v.benar, salah: a.salah + v.salah, beruntun: Math.max(a.beruntun, v.beruntun) } : v;
  }

  const lencanaDidapat = { ...akun.lencanaDidapat };
  for (const [k, t] of Object.entries(off.lencanaDidapat)) {
    if (!lencanaDidapat[k] || t < lencanaDidapat[k]) lencanaDidapat[k] = t;
  }

  return {
    ...akun,
    progres,
    harian,
    hariAktif,
    penempatan,
    pengguna: { ...akun.pengguna, penempatan },
    antrian,
    latihan: { ...akun.latihan, ...off.latihan },
    konsepStat,
    lencanaDidapat,
    pengingat: off.pengingat.aktif && !akun.pengingat.aktif ? off.pengingat : akun.pengingat,
    kasusTerakhir: off.kasusTerakhir ?? akun.kasusTerakhir,
  };
}

export async function masuk(email: string, kata_sandi: string) {
  const r = await api<{ token: string; pengguna: Pengguna }>('/api/auth/masuk', { isi: { email, kata_sandi } });
  await terimaAkun(r.token, r.pengguna);
  return r.pengguna;
}

export async function daftar(isi: { nama: string; email: string; kata_sandi: string; sekolah?: string; kode_kelas?: string; avatar?: string }) {
  const r = await api<{ token: string; pengguna: Pengguna }>('/api/auth/daftar', { isi });
  await terimaAkun(r.token, r.pengguna);
  return r.pengguna;
}

export async function daftarGuru(isi: { nama: string; email: string; kata_sandi: string; sekolah?: string; kode_guru: string }) {
  const r = await api<{ token: string; pengguna: Pengguna }>('/api/auth/daftar-guru', { isi });
  await terimaAkun(r.token, r.pengguna);
  return r.pengguna;
}

export async function keluar() {
  const s = keadaan.s;
  if (jamSimpan) clearTimeout(jamSimpan);
  if (s) await simpanJson('sqlidik:data:' + s.pengguna.id, s);
  await simpanToken(null);
  await simpanJson('sqlidik:pengguna', null);
  // Progres main offline tetap di perangkat dan bisa dilanjutkan dari layar judul.
  ubah((k) => ({ ...k, token: null, s: null, sinkron: { jalan: false, galat: null, terakhir: null } }));
}

export function adaAntrian(s: Simpanan | null): boolean {
  if (!s) return false;
  const a = s.antrian;
  return a.progres.length + a.riwayat.length + a.harian.length + a.hariAktif.length > 0 || a.penempatan;
}

async function segarkanAkun() {
  const token = keadaan.token;
  if (!token) return;
  try {
    const r = await api<{ pengguna: Pengguna }>('/api/auth/saya', { token });
    await simpanJson('sqlidik:pengguna', r.pengguna);
    ubahS((s) => ({ ...s, pengguna: r.pengguna }));
    if (r.pengguna.peran === 'siswa') {
      await sinkron();
      muatKelas();
    } else {
      muatKasusGuruSendiri();
    }
  } catch (e) {
    if (e instanceof GalatApi && e.status === 401) await keluar();
  }
}

export async function ubahProfil(isi: { nama?: string; avatar?: string; sekolah?: string }) {
  if (sedangOffline(keadaan.s)) {
    const lama = keadaan.s!.pengguna;
    const nama = isi.nama === undefined ? lama.nama : isi.nama.trim().slice(0, 80);
    if (!nama) throw new Error('Nama belum diisi.');
    const p: Pengguna = { ...lama, nama, avatar: isi.avatar ?? lama.avatar };
    await simpanJson('sqlidik:pengguna', p);
    await simpanJson(KUNCI_PROFIL_OFFLINE, p);
    ubahS((s) => ({ ...s, pengguna: p }));
    ubah((k) => ({ ...k, profilOffline: p }));
    return;
  }
  const r = await api<{ pengguna: Pengguna }>('/api/auth/saya', { metode: 'PATCH', isi, token: keadaan.token });
  await simpanJson('sqlidik:pengguna', r.pengguna);
  ubahS((s) => ({ ...s, pengguna: r.pengguna }));
}

/* ---------------------------------------------------------------- sinkron */

function gabungProgres(a: ProgresLokal | undefined, b: ProgresLokal): ProgresLokal {
  if (!a) return { ...b };
  const minNull = (x: number | null, y: number | null) => (x === null ? y : y === null ? x : Math.min(x, y));
  const minTanggal = (x: string | null, y: string | null) => (!x ? y : !y ? x : x < y ? x : y);
  return {
    id_kasus: a.id_kasus,
    status: a.status === 'selesai' || b.status === 'selesai' ? 'selesai' : 'berjalan',
    bintang: Math.max(a.bintang, b.bintang),
    jumlah_percobaan: Math.max(a.jumlah_percobaan, b.jumlah_percobaan),
    petunjuk_dipakai: Math.max(a.petunjuk_dipakai, b.petunjuk_dipakai),
    salah_tuduh: Math.max(a.salah_tuduh, b.salah_tuduh),
    durasi_detik: minNull(a.durasi_detik, b.durasi_detik),
    selesai_pada: minTanggal(a.selesai_pada, b.selesai_pada),
  };
}

function gabungServer(s: Simpanan, data: any): Simpanan {
  const progres = { ...s.progres };
  for (const p of data.progres ?? []) progres[p.id_kasus] = gabungProgres(progres[p.id_kasus], p);
  const harian = { ...s.harian };
  for (const h of data.harian ?? []) {
    const lokal = harian[h.tanggal];
    if (!lokal || h.durasi_detik < lokal.durasi_detik) harian[h.tanggal] = h;
  }
  const hariAktif = { ...s.hariAktif };
  for (const h of data.hari_aktif ?? []) if (!hariAktif[h.tanggal]) hariAktif[h.tanggal] = { pemulihan: h.pemulihan };
  const lencanaDidapat = { ...(data.statistik?.lencana_didapat ?? {}), ...s.lencanaDidapat };
  const penempatan = s.antrian.penempatan ? s.penempatan : (data.penempatan ?? s.penempatan);
  return { ...s, progres, harian, hariAktif, lencanaDidapat, penempatan };
}

let janjiSinkron: Promise<void> | null = null;

export function sinkron(): Promise<void> {
  if (janjiSinkron) return janjiSinkron;
  janjiSinkron = jalankanSinkron().finally(() => {
    janjiSinkron = null;
  });
  return janjiSinkron;
}

async function jalankanSinkron() {
  const { token, s } = keadaan;
  if (!token || !s || s.pengguna.peran !== 'siswa') return;
  const a = s.antrian;
  // Batas per kiriman mengikuti batas di server. Sisanya dikirim pada putaran berikutnya.
  const progresTerkirim = a.progres.slice(0, 500).map((id) => s.progres[id]).filter(Boolean);
  const harianTerkirim = a.harian.slice(0, 100).map((t) => s.harian[t]).filter(Boolean);
  const riwayatTerkirim = a.riwayat.slice(0, 500);
  const hariDikirim = a.hariAktif.slice(0, 100);
  const terpotong = a.progres.length > 500 || a.harian.length > 100 || a.riwayat.length > 500 || a.hariAktif.length > 100;
  const kirim = {
    progres: progresTerkirim,
    riwayat: riwayatTerkirim,
    harian: harianTerkirim,
    hari_aktif: hariDikirim.map((t) => ({ tanggal: t, pemulihan: s.hariAktif[t]?.pemulihan ?? false })),
    penempatan: a.penempatan ? s.penempatan : null,
  };
  const jejak = new Map(progresTerkirim.map((p) => [p.id_kasus, JSON.stringify(p)]));
  const jejakHarian = new Map(harianTerkirim.map((h) => [h.tanggal, JSON.stringify(h)]));
  const idRiwayat = new Set(riwayatTerkirim.map((r) => r.id));
  const hariTerkirim = new Set(hariDikirim);
  const penempatanTerkirim = s.penempatan;
  ubah((k) => ({ ...k, sinkron: { ...k.sinkron, jalan: true } }));
  try {
    const data = await api('/api/sinkron', { isi: kirim, token, waktuHabis: 40000 });
    ubahS((x) => {
      const g = gabungServer(x, data);
      g.antrian = {
        progres: x.antrian.progres.filter((id) => jejak.get(id) !== JSON.stringify(x.progres[id])),
        riwayat: x.antrian.riwayat.filter((r) => !idRiwayat.has(r.id)),
        harian: x.antrian.harian.filter((t) => jejakHarian.get(t) !== JSON.stringify(x.harian[t])),
        hariAktif: x.antrian.hariAktif.filter((t) => !hariTerkirim.has(t)),
        penempatan: x.antrian.penempatan && x.penempatan !== penempatanTerkirim,
      };
      return g;
    });
    ubah((k) => ({ ...k, sinkron: { jalan: false, galat: null, terakhir: new Date().toISOString() } }));
    if (terpotong) setTimeout(() => sinkron(), 0);
  } catch (e) {
    if (e instanceof GalatApi && e.status === 401) {
      await keluar();
      return;
    }
    const pesan = e instanceof Error ? e.message : 'Sinkron gagal.';
    ubah((k) => ({ ...k, sinkron: { ...k.sinkron, jalan: false, galat: pesan } }));
  }
}

AppState.addEventListener('change', (st) => {
  if (st === 'active' && keadaan.s && adaAntrian(keadaan.s)) sinkron();
});

/* ---------------------------------------------------------------- kelas */

export async function muatKelas(): Promise<KelasSiswa[] | null> {
  const { token, s } = keadaan;
  if (!token || !s || s.pengguna.peran !== 'siswa') return null;
  const r = await api<{ kelas: KelasSiswa[]; kasus_guru: Kasus[] }>('/api/kelas/saya', { token });
  const kasusGuru = Object.fromEntries(r.kasus_guru.map((k) => [k.id, k]));
  ubahS((x) => ({ ...x, kelas: r.kelas, kasusGuru }));
  return r.kelas;
}

export async function gabungKelas(kode: string) {
  const r = await api<{ nama_kelas: string; sudah: boolean }>('/api/kelas/gabung', { isi: { kode }, token: keadaan.token });
  await muatKelas();
  return r;
}

export async function keluarKelas(id: number) {
  await api(`/api/kelas/${id}/keluar`, { metode: 'POST', isi: {}, token: keadaan.token });
  await muatKelas();
}

export async function muatKasusGuruSendiri() {
  const { token, s } = keadaan;
  if (!token || !s || s.pengguna.peran !== 'guru') return [];
  const daftar = await api<Kasus[]>('/api/guru/kasus', { token });
  ubahS((x) => ({ ...x, kasusGuru: Object.fromEntries(daftar.map((k) => [k.id, k])) }));
  return daftar;
}

/* ---------------------------------------------------------------- permainan */

function progresAwal(id: string): ProgresLokal {
  return { id_kasus: id, status: 'berjalan', bintang: 0, jumlah_percobaan: 0, petunjuk_dipakai: 0, salah_tuduh: 0, durasi_detik: null, selesai_pada: null };
}

function tambahUnik(xs: string[], x: string): string[] {
  return xs.includes(x) ? xs : [...xs, x];
}

function tandaiAktif(s: Simpanan, tanggal: string, pemulihan = false): Simpanan {
  if (s.hariAktif[tanggal]) return s;
  return {
    ...s,
    hariAktif: { ...s.hariAktif, [tanggal]: { pemulihan } },
    antrian: { ...s.antrian, hariAktif: tambahUnik(s.antrian.hariAktif, tanggal) },
  };
}

export function catatPercobaan(idKasus: string, isi: { id_langkah: string | null; konsep: string | null; teks_query: string; hasil_benar: boolean; jenis_error?: string | null; pesan_error?: string | null }, hitungKeProgres = true) {
  ubahS((s) => {
    const r: Riwayat = {
      id: idAcak(), id_kasus: idKasus, id_langkah: isi.id_langkah, konsep: isi.konsep, teks_query: isi.teks_query.slice(0, 2000),
      hasil_benar: isi.hasil_benar, jenis_error: isi.jenis_error ?? null, pesan_error: isi.pesan_error ?? null,
      dijalankan_pada: new Date().toISOString(),
    };
    const riwayat = [...s.antrian.riwayat, r].slice(-800);
    let baru: Simpanan = { ...s, antrian: { ...s.antrian, riwayat } };
    if (isi.konsep) {
      const lama = s.konsepStat[isi.konsep] ?? { benar: 0, salah: 0, beruntun: 0 };
      baru.konsepStat = {
        ...s.konsepStat,
        [isi.konsep]: isi.hasil_benar ? { ...lama, benar: lama.benar + 1 } : { ...lama, salah: lama.salah + 1, beruntun: 0 },
      };
    }
    if (hitungKeProgres) {
      const p = s.progres[idKasus] ?? progresAwal(idKasus);
      baru.progres = { ...s.progres, [idKasus]: { ...p, jumlah_percobaan: p.jumlah_percobaan + 1 } };
      baru.antrian = { ...baru.antrian, progres: tambahUnik(baru.antrian.progres, idKasus) };
    }
    return baru;
  });
}

export function belanjaPetunjuk(idKasus: string): boolean {
  const s = keadaan.s;
  if (!s) return false;
  if (statistikDari(s).koin < 5) return false;
  ubahS((x) => {
    const p = x.progres[idKasus] ?? progresAwal(idKasus);
    return {
      ...x,
      progres: { ...x.progres, [idKasus]: { ...p, petunjuk_dipakai: p.petunjuk_dipakai + 1 } },
      antrian: { ...x.antrian, progres: tambahUnik(x.antrian.progres, idKasus) },
    };
  });
  return true;
}

export function catatSalahTuduh(idKasus: string) {
  ubahS((x) => {
    const p = x.progres[idKasus] ?? progresAwal(idKasus);
    return {
      ...x,
      progres: { ...x.progres, [idKasus]: { ...p, salah_tuduh: p.salah_tuduh + 1 } },
      antrian: { ...x.antrian, progres: tambahUnik(x.antrian.progres, idKasus) },
    };
  });
}

export type Hadiah = {
  xp: number;
  koin: number;
  streak: number;
  lencanaBaru: string[];
  bintangSebelumnya: number;
  /** Streak bertambah atau pulih lewat kasus pemulihan. */
  streakNaik: boolean;
  /** Nama pangkat baru kalau pemain naik pangkat. */
  pangkatBaru: string | null;
  /** Nomor berkas yang baru terbuka karena kasus ini. */
  berkasBaru: number[];
};

function hitungHadiah(sebelum: Simpanan, sesudah: Simpanan, bintangLama: number): Hadiah {
  const a = statistikDari(sebelum);
  const b = statistikDari(sesudah);
  return {
    xp: b.xp - a.xp,
    koin: b.koin - a.koin,
    streak: b.streak,
    lencanaBaru: b.lencana.filter((l) => !a.lencana.includes(l)),
    bintangSebelumnya: bintangLama,
    streakNaik: b.streak > a.streak,
    pangkatBaru: b.pangkat !== a.pangkat ? b.namaPangkat : null,
    berkasBaru: BERKAS.filter((x) => !berkasTerbuka(x.nomor, sebelum.progres, sebelum.penempatan) && berkasTerbuka(x.nomor, sesudah.progres, sesudah.penempatan)).map((x) => x.nomor),
  };
}

export function selesaikanKasus(idKasus: string, bintang: number, durasiDetik: number): Hadiah {
  const sebelum = keadaan.s!;
  const lama = sebelum.progres[idKasus];
  ubahS((x) => {
    const p = x.progres[idKasus] ?? progresAwal(idKasus);
    const kini = new Date().toISOString();
    let baru: Simpanan = {
      ...x,
      progres: {
        ...x.progres,
        [idKasus]: {
          ...p,
          status: 'selesai',
          bintang: Math.max(p.bintang, bintang),
          durasi_detik: p.durasi_detik === null ? durasiDetik : Math.min(p.durasi_detik, durasiDetik),
          selesai_pada: p.selesai_pada ?? kini,
        },
      },
      antrian: { ...x.antrian, progres: tambahUnik(x.antrian.progres, idKasus) },
    };
    baru = tandaiAktif(baru, tanggalWIB());
    return baru;
  });
  const hadiah = hitungHadiah(sebelum, keadaan.s!, lama?.bintang ?? 0);
  catatLencana(hadiah.lencanaBaru);
  sinkron();
  return hadiah;
}

export function selesaikanHarian(kasus: Kasus, tanggal: string, isi: { durasi: number; percobaan: number; petunjuk: number; bintang: number }, pemulihan: boolean): Hadiah {
  const sebelum = keadaan.s!;
  const hariIni = tanggalWIB();
  ubahS((x) => {
    let baru = { ...x };
    const p = x.progres[kasus.id] ?? progresAwal(kasus.id);
    baru.progres = { ...x.progres, [kasus.id]: { ...p, status: 'selesai', bintang: Math.max(p.bintang, isi.bintang), selesai_pada: p.selesai_pada ?? new Date().toISOString() } };
    baru.antrian = { ...x.antrian, progres: tambahUnik(x.antrian.progres, kasus.id) };
    if (!pemulihan && tanggal === hariIni && harianUntuk(hariIni).id === kasus.id) {
      const lama = x.harian[tanggal];
      if (!lama || isi.durasi < lama.durasi_detik) {
        baru.harian = {
          ...x.harian,
          [tanggal]: {
            tanggal, id_kasus: kasus.id, durasi_detik: isi.durasi, jumlah_percobaan: isi.percobaan,
            petunjuk_dipakai: isi.petunjuk, bintang: isi.bintang, selesai_pada: new Date().toISOString(),
          },
        };
        baru.antrian = { ...baru.antrian, harian: tambahUnik(baru.antrian.harian, tanggal) };
      }
    }
    if (pemulihan) baru = tandaiAktif(baru, geserTanggal(hariIni, -1), true);
    baru = tandaiAktif(baru, hariIni);
    return baru;
  });
  const hadiah = hitungHadiah(sebelum, keadaan.s!, 0);
  catatLencana(hadiah.lencanaBaru);
  sinkron();
  return hadiah;
}

function catatLencana(baru: string[]) {
  if (!baru.length) return;
  const kini = new Date().toISOString();
  ubahS((x) => ({ ...x, lencanaDidapat: { ...Object.fromEntries(baru.map((l) => [l, kini])), ...x.lencanaDidapat } }));
}

/** Latihan Ruang Arsip tidak memberi XP, tetapi tetap dihitung sebagai hari bermain. */
export function catatLatihan(id: string, konsep: Konsep, modeUlang: boolean): { paham: boolean } {
  let paham = false;
  ubahS((x) => {
    let baru: Simpanan = { ...x, latihan: { ...x.latihan, [id]: { selesai: true } } };
    if (modeUlang) {
      const st = x.konsepStat[konsep] ?? { benar: 0, salah: 0, beruntun: 0 };
      const beruntun = st.beruntun + 1;
      if (beruntun >= 3) {
        paham = true;
        baru.konsepStat = { ...x.konsepStat, [konsep]: { benar: 0, salah: 0, beruntun: 0 } };
      } else {
        baru.konsepStat = { ...x.konsepStat, [konsep]: { ...st, beruntun } };
      }
    }
    baru = tandaiAktif(baru, tanggalWIB());
    return baru;
  });
  sinkron();
  return { paham };
}

export function konsepLemah(s: Simpanan): { konsep: Konsep; salah: number; benar: number; beruntun: number }[] {
  return (Object.entries(s.konsepStat) as [Konsep, { benar: number; salah: number; beruntun: number }][])
    .filter(([, v]) => v.salah >= 3 && v.salah >= v.benar * 0.5)
    .map(([konsep, v]) => ({ konsep, ...v }))
    .sort((a, b) => b.salah - a.salah);
}

export function simpanPenempatan(level: number) {
  ubahS((x) => ({ ...x, penempatan: level, pengguna: { ...x.pengguna, penempatan: level }, antrian: { ...x.antrian, penempatan: true } }));
  sinkron();
}

export function tandaiKasusTerakhir(id: string) {
  ubahS((x) => ({ ...x, kasusTerakhir: id }));
}

export async function aturPengingatHarian(aktif: boolean, jam: number, menit: number) {
  const r = await aturPengingat(aktif, jam, menit);
  if (r.ok || !aktif) ubahS((x) => ({ ...x, pengingat: { aktif: aktif && r.ok, jam, menit } }));
  return r;
}

export function kasusDariId(id: string): Kasus | undefined {
  return cariKasus(id, keadaan.s?.kasusGuru ?? {});
}

export async function ambilKasusDariServer(id: string): Promise<Kasus | undefined> {
  const { token } = keadaan;
  if (!token) return undefined;
  const k = await api<Kasus>(`/api/kasus/${id}`, { token });
  ubahS((x) => ({ ...x, kasusGuru: { ...x.kasusGuru, [k.id]: k } }));
  return k;
}
