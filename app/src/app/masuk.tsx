import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { AVATAR, AVATAR_PEMAIN, A } from '../aset';
import { Gerak } from '../komponen/gerak';
import { Layar } from '../komponen/layar';
import { Pengaturan } from '../komponen/pengaturan';
import { Isian, Judul, Kotak, Label, Pesan, Tab, Teks, Tombol } from '../komponen/ui';
import { GalatApi } from '../api/klien';
import { ambilKeadaan, daftar, daftarGuru, masuk, mulaiOffline, sedangOffline, useToko } from '../data/toko';
import { efek, useMusikLayar } from '../suara/mesin';
import { W } from '../tema';

type Mode = 'masuk' | 'daftar' | 'guru' | 'offline';

export default function LayarMasuk() {
  const param = useLocalSearchParams<{ tab?: string }>();
  const [mode, setMode] = useState<Mode>(param.tab === 'daftar' ? 'daftar' : param.tab === 'offline' ? 'offline' : 'masuk');
  const info = useToko((k) => k.infoServer);
  // Pemain offline yang mau menyimpan progresnya ke akun. Nama dan avatarnya dipakai sebagai isian awal.
  const sesiOffline = useToko((k) => (sedangOffline(k.s) ? k.s!.pengguna : null));
  const [nama, setNama] = useState(sesiOffline?.nama ?? '');
  const [email, setEmail] = useState('');
  const [sandi, setSandi] = useState('');
  const [sekolah, setSekolah] = useState('');
  const [kodeKelas, setKodeKelas] = useState('');
  const [kodeGuru, setKodeGuru] = useState('');
  const [avatar, setAvatar] = useState(sesiOffline?.avatar ?? 'pemain_01');
  const [galat, setGalat] = useState<string | null>(null);
  const [proses, setProses] = useState(false);
  const [atur, setAtur] = useState(false);
  useMusikLayar('musik_judul', { hujan: true });

  const lanjutMain = () => {
    const x = ambilKeadaan().s;
    if (x?.pengguna.peran === 'guru') router.replace('/kelas');
    else if (x?.penempatan === null) router.replace('/penempatan');
    else router.replace('/peta');
  };

  const mainOffline = async () => {
    setGalat(null);
    if (!nama.trim()) return setGalat('Nama belum diisi.');
    setProses(true);
    try {
      await mulaiOffline({ nama, avatar });
      lanjutMain();
    } catch (e: any) {
      setGalat(e?.message ?? 'Terjadi kesalahan.');
    } finally {
      setProses(false);
    }
  };

  const kirim = async () => {
    setGalat(null);
    if (mode === 'offline') return mainOffline();
    if (!email.trim() || !sandi) return setGalat('Email dan kata sandi belum diisi.');
    if (mode !== 'masuk' && !nama.trim()) return setGalat('Nama belum diisi.');
    if (mode !== 'masuk' && sandi.length < 6) return setGalat('Kata sandi minimal 6 karakter.');
    if (mode === 'guru' && !kodeGuru.trim()) return setGalat('Kode pendaftaran guru belum diisi.');
    setProses(true);
    try {
      const p =
        mode === 'masuk'
          ? await masuk(email, sandi)
          : mode === 'daftar'
            ? await daftar({ nama, email, kata_sandi: sandi, sekolah, kode_kelas: kodeKelas || undefined, avatar })
            : await daftarGuru({ nama, email, kata_sandi: sandi, sekolah, kode_guru: kodeGuru });
      // Penempatan diambil dari simpanan yang sudah digabung, karena progres offline bisa membawa hasil tes.
      const x = ambilKeadaan().s;
      // Pemain offline yang menyimpan progres ke akun dikembalikan ke layar asalnya (Kelas, Profil, atau judul).
      if (sesiOffline && p.peran === 'siswa' && router.canGoBack()) router.back();
      else if (p.peran === 'guru') router.replace('/kelas');
      else if (x?.penempatan === null && mode === 'daftar') router.replace('/penempatan');
      else router.replace('/peta');
    } catch (e: any) {
      const pesan = e?.message ?? 'Terjadi kesalahan.';
      setGalat(e instanceof GalatApi && e.status === 0 && !sesiOffline ? pesan + ' Sambil menunggu, kamu bisa main offline dulu. Progresnya bisa dipindah ke akun nanti.' : pesan);
    } finally {
      setProses(false);
    }
  };

  const pilihan: { kode: Mode; label: string }[] = [
    { kode: 'masuk', label: 'MASUK' },
    { kode: 'daftar', label: 'DAFTAR' },
  ];
  if (info?.daftar_guru_terbuka || mode === 'guru') pilihan.push({ kode: 'guru', label: 'GURU' });

  return (
    <Layar latar={A.latar.judul}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ gap: 16 }}>
        <View style={{ alignItems: 'center', marginTop: 8 }}>
          <Gerak jenis="melayang" jarak={3} durasi={1800} patah={3}>
            <Image source={A.logo} style={{ width: 220, height: 48 }} contentFit="contain" />
          </Gerak>
        </View>
        <Tab pilihan={pilihan} nilai={mode} ubah={(m) => { setMode(m); setGalat(null); }} gelap />
        {sesiOffline && (mode === 'masuk' || mode === 'daftar') ? (
          <Pesan teks={`Progres main offline ${sesiOffline.nama} ikut dipindahkan ke akun siswa ini, jadi tidak hilang.`} jenis="info" />
        ) : null}
        {mode === 'offline' ? (
          <Kotak warna={W.kertas} isi={{ gap: 14 }}>
            <Judul ukuran={11}>MAIN TANPA AKUN</Judul>
            <Teks ukuran={16}>Semua kasus, Kasus Harian, dan Ruang Arsip bisa dimainkan tanpa internet. Progres disimpan di perangkat ini saja.</Teks>
            <Teks ukuran={16} warna={W.teksRedup}>Mode Kelas dan papan peringkat butuh akun. Kamu bisa daftar kapan saja, dan progres offline-mu ikut pindah ke akun.</Teks>
            <Isian label="NAMA DETEKTIF" value={nama} onChangeText={setNama} placeholder="Nama panggilan" autoCapitalize="words" maxLength={80} onSubmitEditing={mainOffline} testID="isian-nama-offline" />
            <Label>PILIH AVATAR</Label>
            <PilihAvatar nilai={avatar} ubah={setAvatar} />
            {galat ? <Pesan teks={galat} jenis="galat" /> : null}
            <Tombol label="MULAI MAIN OFFLINE" onPress={mainOffline} memuat={proses} testID="tombol-mulai-offline" />
          </Kotak>
        ) : (
          <Kotak warna={W.kertas} isi={{ gap: 14 }}>
            <Judul ukuran={11}>{mode === 'masuk' ? 'MASUK KE AKUN' : mode === 'daftar' ? 'DAFTAR SEBAGAI SISWA' : 'DAFTAR SEBAGAI GURU'}</Judul>
            {mode !== 'masuk' ? <Isian label="NAMA" value={nama} onChangeText={setNama} placeholder="Nama lengkap" autoCapitalize="words" maxLength={80} /> : null}
            <Isian label="EMAIL" value={email} onChangeText={setEmail} placeholder="nama@email.com" keyboardType="email-address" autoComplete="email" />
            <Isian label="KATA SANDI" value={sandi} onChangeText={setSandi} placeholder="Minimal 6 karakter" secureTextEntry onSubmitEditing={mode === 'masuk' ? kirim : undefined} />
            {mode !== 'masuk' ? <Isian label="SEKOLAH (BOLEH KOSONG)" value={sekolah} onChangeText={setSekolah} placeholder="Contoh: SMK Negeri 1 Bandung" autoCapitalize="words" /> : null}
            {mode === 'daftar' ? (
              <>
                <Isian label="KODE KELAS (BOLEH KOSONG)" value={kodeKelas} onChangeText={(t) => setKodeKelas(t.toUpperCase())} placeholder="Dari gurumu, misalnya K7RPL2" maxLength={12} autoCapitalize="characters" />
                <Label>PILIH AVATAR</Label>
                <PilihAvatar nilai={avatar} ubah={setAvatar} />
              </>
            ) : null}
            {mode === 'guru' ? (
              <>
                <Isian label="KODE PENDAFTARAN GURU" value={kodeGuru} onChangeText={setKodeGuru} placeholder="Dari pengelola SQLidik" secureTextEntry />
                <Teks ukuran={15} warna={W.teksRedup}>Akun guru hanya bisa dibuat dengan kode dari pengelola, supaya Mode Kelas tidak bisa dibuka sembarang orang.</Teks>
              </>
            ) : null}
            {galat ? <Pesan teks={galat} jenis="galat" /> : null}
            <Tombol label={mode === 'masuk' ? 'MASUK' : 'DAFTAR'} onPress={kirim} memuat={proses} testID="tombol-kirim" />
          </Kotak>
        )}
        {!sesiOffline && mode !== 'offline' ? (
          <Tombol label="MAIN OFFLINE TANPA AKUN" varian="gelap" kecil onPress={() => { setMode('offline'); setGalat(null); }} testID="tombol-ke-offline" />
        ) : null}
        {router.canGoBack() ? <Tombol label="KEMBALI" varian="navy" kecil suara="ui_kembali" onPress={() => router.back()} /> : null}
        <Tombol label="PENGATURAN" varian="navy" kecil onPress={() => setAtur(true)} />
      </KeyboardAvoidingView>
      <Pengaturan terbuka={atur} tutup={() => setAtur(false)} />
    </Layar>
  );
}

function PilihAvatar({ nilai, ubah }: { nilai: string; ubah: (a: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
      {AVATAR_PEMAIN.map((a) => (
        <Pressable key={a} onPress={() => { efek('ui_tap'); ubah(a); }} accessibilityLabel={'Avatar ' + a} accessibilityState={{ selected: nilai === a }}>
          <View style={{ borderWidth: 3, borderColor: nilai === a ? W.emas : W.tinta, backgroundColor: nilai === a ? W.emasMuda : W.kertasPutih }}>
            <Image source={AVATAR[a]} style={{ width: 58, height: 58 }} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}
