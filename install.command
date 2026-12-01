#!/bin/bash
# ==========================================================================
#  AutoSupers - installer Premiere Pro (macOS)
#  Klik dua kali file ini. Terminal akan terbuka dan memasang semuanya.
#  (Pertama kali: klik kanan > Open, kalau macOS bilang "unidentified developer".)
# ==========================================================================

cd "$(dirname "$0")" || exit 1
SRC="$(pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/com.autosupers.panel"
MODELS="$HOME/Library/Application Support/AutoSupers/models"
[ -n "$AUTOSUPERS_TEST_DEST" ] && DEST="$AUTOSUPERS_TEST_DEST"
[ -n "$AUTOSUPERS_TEST_MODELS" ] && MODELS="$AUTOSUPERS_TEST_MODELS"
MODEL_FILE="ggml-large-v3-turbo-q5_0.bin"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$MODEL_FILE"
MODEL_SHA="394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"
VAD_FILE="ggml-silero-v5.1.2.bin"
VAD_URL="https://huggingface.co/ggml-org/whisper-vad/resolve/main/$VAD_FILE"
FF_PAGE="https://ffmpeg.martin-riedl.de"

finish() {
  echo
  [ -z "$AUTOSUPERS_NONINTERACTIVE" ] && read -r -n 1 -s -p "  Tekan tombol apa saja untuk menutup jendela ini."
  echo
  exit "${1:-0}"
}

clear
echo
echo "  =============================================="
echo "     AutoSupers untuk Premiere Pro  -  Install"
echo "  =============================================="
echo

if [ ! -f "$SRC/premiere/CSXS/manifest.xml" ] || [ ! -f "$SRC/core/index.js" ]; then
  echo "  [X] File installer tidak lengkap."
  echo "      Pastikan folder \"premiere\", \"core\" dan \"bin\" ada di sebelah install.command."
  finish 1
fi
if [ "$(uname -m)" != "arm64" ]; then
  echo "  [X] AutoSupers versi ini butuh Mac Apple Silicon (M1 atau lebih baru)."
  finish 1
fi

while [ -z "$AUTOSUPERS_TEST_DEST" ] && pgrep -f "Adobe Premiere Pro" >/dev/null 2>&1; do
  echo "  [!] Premiere Pro sedang terbuka."
  read -r -n 1 -s -p "      Tutup Premiere dulu, lalu tekan tombol apa saja untuk lanjut."
  echo
done

# --- 1. Salin panel -------------------------------------------------------------
echo "  [1/4] Memasang panel AutoSupers..."
KEEP=""
if [ -x "$DEST/bin/ffmpeg" ]; then KEEP="$(mktemp -d)"; cp "$DEST/bin/ffmpeg" "$KEEP/"; fi
rm -rf "$DEST"
mkdir -p "$DEST" || { echo "  [X] Tidak bisa membuat $DEST"; finish 1; }
mkdir -p "$DEST/bin" && cp -R "$SRC/premiere/." "$DEST/" && cp -R "$SRC/core" "$DEST/core" && cp -R "$SRC/bin/mac-arm64" "$DEST/bin/mac-arm64" || { echo "  [X] Gagal menyalin file."; finish 1; }
[ -n "$KEEP" ] && cp "$KEEP/ffmpeg" "$DEST/bin/" && rm -rf "$KEEP"
chmod +x "$DEST/bin/mac-arm64/whisper-cli"
xattr -dr com.apple.quarantine "$DEST/bin" >/dev/null 2>&1
echo "        OK  ->  $DEST"

# --- 2. Izinkan panel -----------------------------------------------------------
echo "  [2/4] Mengizinkan panel di Premiere..."
if [ -z "$AUTOSUPERS_TEST_DEST" ]; then
  for v in 9 10 11 12 13; do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done
fi
echo "        OK"

# --- 3. Model suara Whisper -------------------------------------------------------
echo "  [3/4] Memeriksa model suara Whisper..."
mkdir -p "$MODELS"
model_ok() { [ -f "$1" ] && [ "$(shasum -a 256 "$1" | cut -d' ' -f1)" = "$MODEL_SHA" ]; }
if model_ok "$MODELS/$MODEL_FILE"; then
  echo "        Model sudah ada."
elif model_ok "$SRC/models/$MODEL_FILE"; then
  # Model di folder "models" sebelah installer: disalin, tanpa unduh.
  echo "        Menyalin model dari folder installer..."
  cp "$SRC/models/$MODEL_FILE" "$MODELS/$MODEL_FILE" && echo "        OK"
else
  echo "        Mengunduh model (sekitar 550 MB, sekali saja)..."
  if curl -fL --progress-bar --max-time 3600 -o "$MODELS/$MODEL_FILE.part" "$MODEL_URL" \
     && [ "$(shasum -a 256 "$MODELS/$MODEL_FILE.part" | cut -d' ' -f1)" = "$MODEL_SHA" ]; then
    mv "$MODELS/$MODEL_FILE.part" "$MODELS/$MODEL_FILE"
    echo "        OK"
  else
    rm -f "$MODELS/$MODEL_FILE.part"
    echo "  [X] Model gagal diunduh atau rusak. Cek koneksi internet lalu jalankan installer lagi."
    finish 1
  fi
fi
[ -f "$MODELS/$VAD_FILE" ] || cp "$SRC/models/$VAD_FILE" "$MODELS/" 2>/dev/null || curl -fsSL --max-time 300 -o "$MODELS/$VAD_FILE" "$VAD_URL" || echo "        [!] Model deteksi suara gagal diunduh (tidak wajib)."

# --- 4. ffmpeg ------------------------------------------------------------------
echo "  [4/4] Memeriksa ffmpeg..."
have_ffmpeg() {
  [ -x "$DEST/bin/ffmpeg" ] && return 0
  for d in /opt/homebrew/bin /usr/local/bin /opt/local/bin; do [ -x "$d/ffmpeg" ] && return 0; done
  command -v ffmpeg >/dev/null 2>&1
}
download_ffmpeg() {
  local tmp page url sum
  tmp="$(mktemp -d)"
  page="$(curl -fsSL --max-time 30 "$FF_PAGE/")" || return 1
  url="$(printf '%s' "$page" | grep -o "/download/macos/arm64/[^\"]*/ffmpeg.zip\"" | head -1 | tr -d '"')"
  [ -n "$url" ] || return 1
  curl -fsSL --max-time 600 -o "$tmp/ffmpeg.zip" "$FF_PAGE$url" || return 1
  sum="$(curl -fsSL --max-time 30 "$FF_PAGE$url.sha256" | grep -o -E '[0-9a-f]{64}' | head -1)"
  if [ -n "$sum" ] && [ "$(shasum -a 256 "$tmp/ffmpeg.zip" | cut -d' ' -f1)" != "$sum" ]; then
    echo "        [X] Checksum ffmpeg tidak cocok, file dibuang."; return 1
  fi
  unzip -o -q "$tmp/ffmpeg.zip" -d "$tmp/x" || return 1
  find "$tmp/x" -type f -name ffmpeg -exec cp {} "$DEST/bin/ffmpeg" \;
  chmod +x "$DEST/bin/ffmpeg"; xattr -d com.apple.quarantine "$DEST/bin/ffmpeg" >/dev/null 2>&1
  rm -rf "$tmp"
  "$DEST/bin/ffmpeg" -version >/dev/null 2>&1
}
if have_ffmpeg; then
  echo "        ffmpeg sudah ada."
elif command -v brew >/dev/null 2>&1; then
  brew install ffmpeg || FFFAIL=1
else
  echo "        Mengunduh ffmpeg dari $FF_PAGE ..."
  download_ffmpeg || { rm -f "$DEST/bin/ffmpeg"; FFFAIL=1; }
fi

echo
if [ -n "$FFFAIL" ]; then
  echo "  [!] Panel sudah terpasang, tapi ffmpeg belum. Cek koneksi internet lalu jalankan install.command lagi."
  finish 1
fi
echo "  ----------------------------------------------"
echo "   Selesai! Buka Premiere Pro, lalu pilih"
echo "   Window > Extensions > AutoSupers"
echo "  ----------------------------------------------"
finish 0
