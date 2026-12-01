#!/bin/bash
# Publish a new AutoSupers version. Every installed panel sees it on next
# open and can update with one click.
#
#   ./scripts/release.sh 0.1.1 "Perbaikan kata ulang" "Tombol baru di Review"
#
# What it does: sets the version, builds the small update ZIP (panel +
# engine), writes release/latest.json (version, notes, checksum), commits,
# tags and pushes to GitHub. Whisper and ffmpeg (bin/) are never part of an
# update; a new Whisper build needs the installer.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

die() { echo "Gagal: $*" >&2; exit 1; }

NEW="$1"
[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'pakai: ./scripts/release.sh 0.1.1 "catatan 1" "catatan 2"'
shift
[ $# -ge 1 ] || die "tulis minimal satu catatan perubahan (ditampilkan di panel pengguna)"
CUR="$(node -p "require('./package.json').version")"
if [ -f release/latest.json ]; then
  node -e "
const [a,b]=process.argv.slice(1).map(v=>v.split('.').map(Number));
for(let i=0;i<3;i++){if(a[i]>b[i])process.exit(0);if(a[i]<b[i])break;}
process.exit(1)" "$NEW" "$CUR" || die "versi baru ($NEW) harus lebih tinggi dari versi sekarang ($CUR)"
fi
git rev-parse --git-dir >/dev/null 2>&1 || die "folder ini belum repo git"
git diff --quiet && git diff --cached --quiet || die "masih ada perubahan yang belum di-commit; commit dulu"
node test/check.js >/dev/null || die "cek aturan supers gagal (node test/check.js)"

echo "Versi $CUR -> $NEW"
node -e "const f='package.json',p=require('./'+f);p.version='$NEW';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
sed -i '' -E "s/ExtensionBundleVersion=\"[^\"]+\"/ExtensionBundleVersion=\"$NEW\"/; s/(<Extension Id=\"com.autosupers.panel.main\" Version=)\"[^\"]+\"/\1\"$NEW\"/" premiere/CSXS/manifest.xml
sed -i '' -E "s#<span id=\"appVersion\">[^<]*</span>#<span id=\"appVersion\">$NEW</span>#; s#<strong id=\"settingsVersion\">[^<]*</strong>#<strong id=\"settingsVersion\">$NEW</strong>#" premiere/index.html
node -e "require('./core')" || die "engine tidak bisa dimuat"

ZIP="$(./scripts/build-release.sh --update)"
mkdir -p release
rm -f release/AutoSupers-*.zip
cp "$ZIP" release/
FILE="$(basename "$ZIP")"
SHA="$(shasum -a 256 "release/$FILE" | cut -d' ' -f1)"
node -e "
const notes=process.argv.slice(1);
require('fs').writeFileSync('release/latest.json', JSON.stringify({
  version:'$NEW', date:new Date().toISOString().slice(0,10), file:'$FILE', sha256:'$SHA', notes
}, null, 2)+'\n')" "$@"

git add package.json premiere/CSXS/manifest.xml premiere/index.html release
MSG="Rilis v$NEW"$'\n\n'"$(printf -- '- %s\n' "$@")"
[ -n "$RELEASE_COMMIT_TRAILER" ] && MSG="$MSG"$'\n\n'"$RELEASE_COMMIT_TRAILER"
git commit -q -m "$MSG"
git tag "v$NEW"
git push -q origin HEAD
git push -q origin "v$NEW"
echo "Selesai: v$NEW sudah di GitHub. Panel pengguna akan menawarkan update saat dibuka."
