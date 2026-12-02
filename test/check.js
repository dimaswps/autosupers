'use strict';
// Rulebook checks: examples taken from the Suppers Rulebook (Video Editor
// Playbook, chapter 05). Run: node test/check.js

const assert = require('assert');
const { applyRules, terbilang } = require('../core/rules');
const { layout } = require('../core/segment');
const engine = require('../core');

let failed = 0;
function t(name, fn) {
  try { fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.log('  GAGAL  ' + name + '\n        ' + e.message); }
}

// Words with fake timing, 0.3 s each.
function W(sentence) {
  return sentence.split(/\s+/).map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.28 }));
}
const rules = (s, o) => applyRules(W(s), o).map((w) => w.text).join(' ');
const supers = (s, o) => engine.buildSupers(W(s), o).map((x) => x.lines.join(' / '));

console.log('Gaya dasar');
t('UPPERCASE', () => assert.strictEqual(rules('Kamu asli mana?'), 'KAMU ASLI MANA?'));

console.log('Pronoun');
t('gua/gw/gueh -> GUE', () => assert.strictEqual(rules('gua gw gueh'), 'GUE GUE GUE'));
t('lu/loe/luh -> LO', () => assert.strictEqual(rules('lu loe luh'), 'LO LO LO'));
t('"loh" (partikel) tidak diubah', () => assert.strictEqual(rules('gemes sendiri loh'), 'GEMES SENDIRI LOH'));

console.log('Sensor');
t('anjing -> ANTING', () => assert.strictEqual(rules('anjing lah'), 'ANTING LAH'));
t('anjirr -> BJIR', () => assert.strictEqual(rules('anjirr keren'), 'BJIR KEREN'));
t('babi -> BAYI', () => assert.strictEqual(rules('dasar babi!'), 'DASAR BAYI!'));

console.log('Angka');
t('1-9 jadi huruf', () => assert.strictEqual(rules('ada 5 orang datang'), 'ADA LIMA ORANG DATANG'));
t('awal kalimat jadi huruf', () => assert.strictEqual(rules('75 orang hadir'), 'TUJUH PULUH LIMA ORANG HADIR'));
t('2 digit tetap angka', () => assert.strictEqual(rules('ada 1,250 peserta'), 'ADA 1.250 PESERTA'));
t('ribuan pakai titik', () => assert.strictEqual(rules('harganya 10000000'), 'HARGANYA 10.000.000'));
t('desimal pakai koma', () => assert.strictEqual(rules('isinya 3.5 liter'), 'ISINYA 3,5 LITER'));
t('persen', () => assert.strictEqual(rules('naik 7.25%'), 'NAIK 7,25 PERSEN'));
t('tanggal tetap angka', () => assert.strictEqual(rules('lahir 21 April 1879'), 'LAHIR 21 APRIL 1879'));
t('tanggal 1 digit tetap angka', () => assert.strictEqual(rules('tanggal 5 Mei'), 'TANGGAL 5 MEI'));
t('nama + angka tetap angka', () => assert.strictEqual(rules('pakai iPhone 5'), 'PAKAI IPHONE 5'));
t('terbilang', () => assert.strictEqual(terbilang(1879), 'SERIBU DELAPAN RATUS TUJUH PULUH SEMBILAN'));

console.log('Kamus');
t('kamus multi-kata', () => assert.strictEqual(
  rules('kasih biskut mari sehat', { dictionary: [{ from: 'biskut mari sehat', to: 'Biskuit Marie Sehat' }] }),
  'KASIH BISKUIT MARIE SEHAT'));

console.log('Baris');
t('maks 2 baris', () => {
  const out = supers('gue dari bekasi tapi kerja di jaksel terus tiap hari naik kereta dari stasiun bekasi ke sudirman pagi pagi');
  for (const s of out) assert.ok(s.split(' / ').length <= 2, s);
});
t('kata depan tidak menggantung di ujung baris', () => {
  const out = supers('lo naik kereta di stasiun mana?', { fontSize: 95 });
  assert.deepStrictEqual(out, ['LO NAIK KERETA / DI STASIUN MANA?']);
});
t('kata ulang tidak terpisah', () => {
  const out = supers('dia ngeliat lumba-lumba saat berenang di laut', { fontSize: 95 });
  for (const s of out) assert.ok(!/LUMBA-( \/ |$)/.test(s), s);
  assert.ok(out.join(' ').includes('LUMBA-LUMBA'));
});
t('kata ulang: pagi pagi', () => assert.strictEqual(rules('pagi pagi udah macet'), 'PAGI-PAGI UDAH MACET'));
t('kata ulang: bingung bingungnya', () => assert.strictEqual(rules('lagi bingung bingungnya'), 'LAGI BINGUNG-BINGUNGNYA'));
t('kata ulang: berlari lari', () => assert.strictEqual(rules('dia berlari lari'), 'DIA BERLARI-LARI'));
t('kata ulang: sebesar besarnya', () => assert.strictEqual(rules('sebesar besarnya'), 'SEBESAR-BESARNYA'));
t('kata ulang: makan makanan', () => assert.strictEqual(rules('makan makanan enak'), 'MAKAN-MAKANAN ENAK'));
t('kata ulang: sayur mayur', () => assert.strictEqual(rules('beli sayur mayur'), 'BELI SAYUR-MAYUR'));
t('kata ulang: bolak balik', () => assert.strictEqual(rules('bolak balik terus'), 'BOLAK-BALIK TERUS'));
t('gagap tidak dianggap kata ulang', () => assert.strictEqual(rules('gue gue tuh yang yang'), 'GUE GUE TUH YANG YANG'));
t('koma memisahkan kata ulang', () => assert.strictEqual(rules('makan, makanan'), 'MAKAN, MAKANAN'));
t('kata ulang tidak terpisah baris (umum)', () => {
  const out = supers('mereka main kejar kejaran sama anak anak tetangga tiap sore', { fontSize: 95 });
  assert.ok(out.join(' ').includes('KEJAR-KEJARAN') && out.join(' ').includes('ANAK-ANAK'), out.join(' | '));
});
t('kata depan lain juga tidak menggantung', () => {
  for (const s of ['gue belajar banyak banget tentang editing video', 'kita pergi bareng sama temen kantor kemarin sore', 'ini hadiah untuk kalian semua yang udah nonton']) {
    for (const x of supers(s)) {
      for (const line of x.split(' / ')) assert.ok(!/ (TENTANG|SAMA|UNTUK|BARENG|DENGAN)$/.test(line), line);
    }
  }
});
t('"lumba-" + "lumba" dari Whisper digabung', () => assert.strictEqual(rules('lumba- lumba'), 'LUMBA-LUMBA'));
t('kalimat pendek satu baris', () => assert.deepStrictEqual(supers('Kamu asli mana?'), ['KAMU ASLI MANA?']));
t('titik akhir dihapus', () => assert.deepStrictEqual(supers('Makasih ya.'), ['MAKASIH YA']));

console.log('Satu kata tidak berdiri sendiri');
// Words with explicit timing: "|0.9" = a pause of 0.9 s before the next word.
function Wt(spec) {
  let t = 0; const out = [];
  for (const tok of spec.split(' ')) {
    if (tok[0] === '|') { t += Number(tok.slice(1)); continue; }
    out.push({ text: tok, start: t, end: t + 0.28 }); t += 0.3;
  }
  return out;
}
const lone = (s) => engine.buildSupers(Wt(s), {}).filter((x) => x.lines.join(' ').split(' ').length === 1).map((x) => x.lines[0]);
t('"NAH," ikut supers berikutnya', () => assert.deepStrictEqual(lone('Nah, varian yang pertama ada chicken yuzu, dry ramen dengan topping pop spark'), []));
t('"NAH," + jeda 1 detik tetap digabung', () => assert.deepStrictEqual(lone('Nah, |1 varian yang pertama ada chicken yuzu.'), []));
t('kata terakhir + jeda digabung ke belakang', () => assert.deepStrictEqual(lone('terus kita makan bareng di sana |1 enak.'), []));
t('jeda panjang (3 detik) boleh sendiri', () => assert.deepStrictEqual(lone('oke. |3 jadi gini ceritanya ya'), ['OKE']));

console.log('Edit di Review');
t('pindah baris manual dipertahankan', () => {
  const r = engine.relayout('KAMU ASLI\nMANA?', {});
  assert.deepStrictEqual(r.lines, ['KAMU ASLI', 'MANA?']); assert.strictEqual(r.fits, true); assert.strictEqual(r.manual, true);
});
t('baris manual kebanyakan ditandai', () => assert.strictEqual(engine.relayout('A\nB\nC', {}).fits, false));
t('tanpa pindah baris tetap otomatis', () => assert.ok(!engine.relayout('KAMU ASLI MANA?', {}).manual));
t('ukuran font lebih besar memecah baris', () => {
  const s = 'SAMBIL KETAWA KAYAK GAK SALAH APA APA';
  assert.ok(engine.relayout(s, { fontSize: 120 }).lines.length > engine.relayout(s, { fontSize: 40 }).lines.length ||
    !engine.relayout(s, { fontSize: 120 }).fits);
});

console.log(failed ? `\n${failed} cek gagal.` : '\nSemua cek lolos.');
process.exit(failed ? 1 : 0);
