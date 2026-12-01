#!/bin/bash
# Builds the ZIP to hand to other editors: dist/AutoSupers-<version>.zip
# (panel, engine, Whisper for Mac + Windows, installers).
#
#   ./scripts/build-release.sh               installer downloads the model
#   ./scripts/build-release.sh --with-models model inside the ZIP (~550 MB more)
#   ./scripts/build-release.sh --update      only premiere/ + core/: the small
#                                            file the in-panel updater fetches
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
MODE="${1:-}"
NAME="AutoSupers-$VERSION"
[ "$MODE" = "--update" ] && NAME="AutoSupers-$VERSION-update"
[ "$MODE" = "--with-models" ] && NAME="AutoSupers-$VERSION-lengkap"
STAGE="$ROOT/dist/$NAME"

rm -rf "$STAGE" "$ROOT/dist/$NAME.zip"
mkdir -p "$STAGE"
cp -R "$ROOT/core" "$ROOT/premiere" "$STAGE/"
rm -f "$STAGE/premiere/.debug"

if [ "$MODE" != "--update" ]; then
  cp -R "$ROOT/bin" "$STAGE/"
  cp "$ROOT/install.bat" "$ROOT/uninstall.bat" "$ROOT/install.command" "$ROOT/uninstall.command" "$STAGE/"
  chmod +x "$STAGE/install.command" "$STAGE/uninstall.command" "$STAGE/bin/mac-arm64/whisper-cli"
  if [ "$MODE" = "--with-models" ]; then
    M="$HOME/Library/Application Support/AutoSupers/models"
    mkdir -p "$STAGE/models"
    cp "$M/ggml-large-v3-turbo-q5_0.bin" "$M/ggml-silero-v5.1.2.bin" "$STAGE/models/"
  fi
  cat > "$STAGE/BACA DULU.txt" <<EOF
AutoSupers $VERSION untuk Premiere Pro
======================================

WINDOWS
  1. Ekstrak ZIP ini (klik kanan > Extract All).
  2. Tutup Premiere Pro.
  3. Klik dua kali install.bat
  4. Buka Premiere > Window > Extensions > AutoSupers

MAC (Apple Silicon)
  1. Ekstrak ZIP ini (klik dua kali).
  2. Tutup Premiere Pro.
  3. Klik kanan install.command > Open > Open
     (cukup sekali; berikutnya bisa klik dua kali biasa)
  4. Buka Premiere > Window > Extensions > AutoSupers

Installer mengunduh model suara Whisper (sekitar 550 MB, sekali per komputer)
dan ffmpeg kalau belum ada. Kalau ada folder "models" di sebelah installer,
model disalin dari situ tanpa mengunduh.

Update berikutnya: klik tombol update di panel, tidak perlu install ulang.
Untuk menghapus: jalankan uninstall.bat / uninstall.command.
EOF
  perl -pi -e 's/\n/\r\n/' "$STAGE/BACA DULU.txt"
fi

(cd "$ROOT/dist" && zip -qry "$NAME.zip" "$NAME")
rm -rf "$STAGE"
echo "$ROOT/dist/$NAME.zip"
