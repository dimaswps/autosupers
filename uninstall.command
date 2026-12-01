#!/bin/bash
# ==========================================================================
#  AutoSupers - uninstaller Premiere Pro (macOS)
# ==========================================================================
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.autosupers.panel"
DATA="$HOME/Library/Application Support/AutoSupers"

clear
echo
echo "  =============================================="
echo "     AutoSupers untuk Premiere Pro  -  Uninstall"
echo "  =============================================="
echo

if [ ! -d "$DEST" ] && [ ! -d "$DATA" ]; then
  echo "  AutoSupers tidak terpasang. Tidak ada yang perlu dihapus."
else
  while pgrep -f "Adobe Premiere Pro" >/dev/null 2>&1; do
    echo "  [!] Premiere Pro sedang terbuka."
    read -r -n 1 -s -p "      Tutup Premiere dulu, lalu tekan tombol apa saja untuk lanjut."
    echo
  done
  if [ -d "$DEST" ]; then
    rm -rf "$DEST" && echo "  OK, panel sudah dihapus."
  fi
  if [ -d "$DATA" ]; then
    echo
    echo "  Model suara Whisper (sekitar 550 MB) masih tersimpan di:"
    echo "    $DATA"
    echo "  Kalau disimpan, install ulang tidak perlu mengunduhnya lagi."
    read -r -n 1 -p "  Hapus juga model suaranya? [y/N] " ans
    echo
    case "$ans" in
      y|Y) rm -rf "$DATA" && echo "  Model suara dihapus." ;;
      *) echo "  Model suara disimpan." ;;
    esac
  fi
  echo
  echo "  Catatan: izin panel tanpa tanda tangan (PlayerDebugMode) dibiarkan menyala,"
  echo "  karena mungkin dipakai panel lain. Project dan supers di timeline tidak disentuh."
fi
echo
read -r -n 1 -s -p "  Tekan tombol apa saja untuk menutup jendela ini."
echo
