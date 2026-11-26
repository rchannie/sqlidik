/* Layar Judul */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { A } from '../aset';
import { Pengaturan } from '../komponen/pengaturan';
import { Gerak } from '../komponen/gerak';
import { Layar } from '../komponen/layar';
import { Judul, Teks, Tombol } from '../komponen/ui';
import { ambilKeadaan, mulaiOffline, sedangOffline, useToko } from '../data/toko';
import { useMusikLayar } from '../suara/mesin';
import { W } from '../tema';

export default function LayarJudul() {
  const s = useToko((k) => k.s);
  const profilOffline = useToko((k) => k.profilOffline);
  const offline = sedangOffline(s);
  const [atur, setAtur] = useState(false);
  const [memuat, setMemuat] = useState(false);
  useMusikLayar('musik_judul', { hujan: true });
  const lanjut = () => {
    const x = ambilKeadaan().s;
    if (!x) return router.push('/masuk');
    if (x.pengguna.peran === 'guru') return router.replace('/kelas');
    if (x.penempatan === null) return router.replace('/penempatan');
    router.replace('/peta');
  };
  const mainOffline = async () => {
    // Profil offline yang sudah ada langsung dilanjutkan, tanpa mengisi nama lagi.
    if (!profilOffline) return router.push({ pathname: '/masuk', params: { tab: 'offline' } });
    setMemuat(true);
    try {
      await mulaiOffline();
      lanjut();
    } finally {
      setMemuat(false);
    }
  };
  return (
    <Layar latar={A.latar.judul} gulir={false}>
      <View style={{ flex: 1, padding: 24, justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', marginTop: '22%', gap: 18 }}>
          <Gerak jenis="melayang" jarak={4} durasi={1800} patah={3}>
            <Image source={A.logo} style={{ width: 300, height: 66 }} contentFit="contain" accessibilityLabel="SQLidik" />
          </Gerak>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Judul ukuran={11} warna={W.emas} style={{ textAlign: 'center' }}>
              DETEKTIF DATA SEKOLAH
            </Judul>
            <Gerak jenis="kedip" durasi={900}>
              <Judul ukuran={11} warna={W.emas}>_</Judul>
            </Gerak>
          </View>
        </View>
        <View style={{ gap: 14, marginBottom: 28 }}>
          {s ? (
            <>
              <Teks warna={W.kertas} style={{ textAlign: 'center' }}>
                Halo, {s.pengguna.nama}.{offline ? ' Kamu main offline.' : ''}
              </Teks>
              <Tombol label={s.pengguna.peran === 'guru' ? 'BUKA MODE KELAS' : 'LANJUTKAN'} onPress={lanjut} testID="tombol-lanjut" denyut />
              {offline ? (
                <Tombol label="SIMPAN PROGRES KE AKUN" varian="navy" onPress={() => router.push({ pathname: '/masuk', params: { tab: 'daftar' } })} testID="tombol-simpan-akun" />
              ) : null}
            </>
          ) : (
            <>
              <Tombol label="MULAI PENYELIDIKAN" onPress={() => router.push({ pathname: '/masuk', params: { tab: 'daftar' } })} testID="tombol-mulai" denyut />
              <Tombol label="SUDAH PUNYA AKUN" varian="navy" onPress={() => router.push('/masuk')} />
              <Tombol
                label={profilOffline ? `LANJUT OFFLINE (${profilOffline.nama.split(' ')[0].toUpperCase().slice(0, 10)})` : 'MAIN OFFLINE'}
                varian="gelap"
                onPress={mainOffline}
                memuat={memuat}
                testID="tombol-offline"
              />
            </>
          )}
          <Tombol label="PENGATURAN" varian="navy" kecil onPress={() => setAtur(true)} />
          <Judul ukuran={8} warna={W.abu2} style={{ textAlign: 'center', marginTop: 8 }}>
            VERSI 1.0
          </Judul>
        </View>
      </View>
      <Pengaturan terbuka={atur} tutup={() => setAtur(false)} />
    </Layar>
  );
}
