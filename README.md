# AutoSupers

Supers otomatis untuk Premiere Pro, mengikuti Suppers Rulebook Cretivox. AutoSupers mendengarkan dialog di sequence yang sedang terbuka, menulis supers, lalu memasukkannya ke track video kosong teratas. Semuanya jalan di komputer sendiri: gratis, offline, tanpa akun.

## Cara pakai

1. Buka sequence, lalu **Window → Extensions → AutoSupers**.
2. Pilih track audio yang berisi dialog (A1, A2, …). Musik sebaiknya tidak dipilih.
3. Klik **Buat supers**. Panel akan membaca audio, mendengarkan dialog, dan menyusun supers.
4. Di tab **Review**:
   - edit teks kalau ada typo atau nama yang salah (baris dipecah ulang otomatis);
   - klik bulatan untuk menandai baris **Director** (kuning);
   - klik waktu untuk lompat ke posisi itu di timeline.
5. Klik **Masukkan ke timeline**.

## Aturan yang diterapkan otomatis

- UPPERCASE, maksimal 2 baris. Kalau lebih panjang, dipecah jadi supers berikutnya.
- Kata depan (DI, KE, DARI, PADA, SEJAK, HINGGA) tidak menggantung di ujung baris.
- Kata ulang (LUMBA-LUMBA) tidak dipisah ke dua baris.
- GUE dan LO diseragamkan (bukan GUA, GW, LU, LOE).
- Kata kasar disensor: ANJING → KUCING, BABI → BAYI, ANJIR → BJIR, dan seterusnya. Pilihan pengganti lain ditampilkan di Review.
- Angka: 1–9 ditulis huruf, angka di awal kalimat ditulis huruf, ribuan pakai titik (1.250), desimal pakai koma (3,5), tanggal tetap angka.
- **Kamus** (Pengaturan): `yang terdengar = yang benar`, untuk nama orang, brand, dan istilah internal.

## Cara masuk ke timeline

| Mode | Hasil |
|---|---|
| **Template MOGRT** (disarankan) | Setiap supers jadi klip MOGRT dengan style Cretivox. Director memakai template kuning. |
| **Caption track** | Talent dan Director masuk ke dua caption track terpisah. Style diterapkan sekali lewat Essential Graphics. |

Template MOGRT dibuat sekali di Premiere: buat teks supers sesuai guideline (Acumin Semi-Bold Italic, size 70, shadow, posisi), lalu klik kanan → **Export As Motion Graphics Template**. Buat juga satu versi kuning untuk Director. Setelah itu pilih kedua file `.mogrt` di **Pengaturan**.

## Pasang

Unduh dari GitHub: **Code → Download ZIP** di halaman repo ini, lalu ekstrak. Tutup Premiere dulu, lalu:

| | Install | Uninstall |
|---|---|---|
| **Windows** | klik dua kali `install.bat` | klik dua kali `uninstall.bat` |
| **Mac** (Apple Silicon) | klik dua kali `install.command` (pertama kali: klik kanan → Open → Open) | klik dua kali `uninstall.command` |

Yang dikerjakan installer:

1. Menyalin panel ke folder extension Adobe. Tidak perlu hak Administrator.
2. Mengizinkan Premiere memuat panel yang belum ditandatangani (`PlayerDebugMode`).
3. Memasang **model suara Whisper** (sekitar 550 MB) di:
   - Mac: `~/Library/Application Support/AutoSupers/models`
   - Windows: `%APPDATA%\AutoSupers\models`

   Model hanya diunduh **sekali per komputer**. Update dan install ulang tidak mengunduhnya lagi.
4. Memastikan **ffmpeg** ada. Kalau belum ada, ffmpeg diunduh.

### Supaya tim tidak perlu mengunduh 550 MB

Taruh file model di folder `models` di sebelah installer:

```
AutoSupers/
  install.bat
  install.command
  models/
    ggml-large-v3-turbo-q5_0.bin
    ggml-silero-v5.1.2.bin
  premiere/  core/  bin/
```

Installer akan menyalin model dari folder itu (dan mencocokkan checksum-nya) tanpa mengunduh. Cocok untuk folder Google Drive tim atau flashdisk.

## Update

Panel mengecek GitHub setiap kali dibuka. Kalau ada versi baru, tombol update di pojok kanan atas diberi titik. Klik tombolnya, lalu klik **Update sekarang**. Panel memuat ulang sendiri, dan update tidak mengunduh ulang model maupun Whisper.

Untuk merilis versi baru (developer):

```bash
./scripts/release.sh 0.1.1 "Catatan perubahan 1" "Catatan perubahan 2"
```

## Kecepatan

- **Mac Apple Silicon:** video 1–2 menit selesai dalam sekitar 15 detik.
- **Windows:** memakai CPU, jadi lebih lambat. Perkiraannya 1–3 menit untuk video 1–2 menit, tergantung prosesornya.

## Keamanan

AutoSupers hanya **membaca** media. Audio dibaca dengan ffmpeg ke file sementara, lalu langsung dihapus setelah selesai. Footage tidak pernah diubah, dipindah, atau dihapus.

## Untuk developer

- `node test/check.js`: cek aturan Suppers Rulebook.
- `node cli/autosupers.js video.mp4 --srt out.srt`: coba engine tanpa Premiere.
- `bin/mac-arm64/whisper-cli` dibuild dari whisper.cpp (Metal). Commit-nya ada di `WHISPER_CPP_COMMIT`.
- `bin/win-x64/` berisi rilis resmi whisper.cpp `b5907` (`whisper-blas-bin-x64.zip`, lihat `SOURCE.txt`).
