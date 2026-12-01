'use strict';
// Cretivox Suppers Rulebook, applied word by word to the transcript:
// GUE/LO, censored swear words, number style, UPPERCASE, and the user's own
// dictionary (names, brands, terms Whisper gets wrong).
//
// Rules that decide where lines break (max 2 lines, no hanging
// prepositions, no split repeated words) live in segment.js.

const PRONOUNS = {
  GUA: 'GUE', GW: 'GUE', GWE: 'GUE', GUEH: 'GUE', GUAH: 'GUE', GWA: 'GUE',
  LU: 'LO', LOE: 'LO', LUH: 'LO', ELU: 'ELO', LOK: 'LO',
};

// Swear word -> replacement. Each has alternatives from the rulebook; the
// first is used and the rest are offered in the review list.
const CENSOR = {
  ANJING: ['ANTING', 'KUCING', 'KAMBING', 'GUGUK', 'KANCING', 'MANCING', 'MADING'],
  NJING: ['NTING', 'CING'],
  BABI: ['BAYI', 'BAGI', 'BABY', 'BUDDY'],
  KONTOL: ['KONTROL', 'KONCI', 'BOTOL', 'KONTAK'],
  ANJIR: ['BJIR', 'BANJIR', 'TAJIR'],
};

const MONTHS = new Set(['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS',
  'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER', 'JAN', 'FEB', 'MAR', 'APR', 'JUN', 'JUL', 'AGU', 'AGS',
  'SEP', 'OKT', 'NOV', 'DES']);

const ONES = ['NOL', 'SATU', 'DUA', 'TIGA', 'EMPAT', 'LIMA', 'ENAM', 'TUJUH', 'DELAPAN', 'SEMBILAN',
  'SEPULUH', 'SEBELAS'];

// Indonesian number words ("terbilang"), integers only.
function terbilang(n) {
  n = Math.floor(n);
  if (n < 12) return ONES[n];
  if (n < 20) return ONES[n - 10] + ' BELAS';
  if (n < 100) return (ONES[Math.floor(n / 10)] + ' PULUH' + (n % 10 ? ' ' + ONES[n % 10] : ''));
  if (n < 200) return 'SERATUS' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' RATUS' + (n % 100 ? ' ' + terbilang(n % 100) : '');
  if (n < 2000) return 'SERIBU' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
  const units = [[1e12, 'TRILIUN'], [1e9, 'MILIAR'], [1e6, 'JUTA'], [1e3, 'RIBU']];
  for (const [u, name] of units) {
    if (n >= u) {
      const head = Math.floor(n / u), rest = n % u;
      return terbilang(head) + ' ' + name + (rest ? ' ' + terbilang(rest) : '');
    }
  }
  return String(n);
}

// "1,250" / "1.250" / "10000" -> { int, dec } ; "3.5" / "3,5" -> decimal.
// A separator followed by exactly three digits is a thousands separator.
function parseNumber(s) {
  if (!/^\d+(?:[.,]\d+)*$/.test(s)) return null;
  const parts = s.split(/[.,]/);
  if (parts.length === 1) return { int: parts[0], dec: '' };
  const last = parts[parts.length - 1];
  const groupsOk = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3;
  if (groupsOk) return { int: parts.join(''), dec: '' };
  // Mixed: "1.250,5" or "1,250.5" -> last separator is the decimal one.
  return { int: parts.slice(0, -1).join(''), dec: last };
}

function formatNumber(n) {
  const int = n.int.replace(/^0+(?=\d)/, '');
  const grouped = int.length > 4 || (int.length === 4 && !n.isYear)
    ? int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : int;
  return grouped + (n.dec ? ',' + n.dec : '');
}

// Split "Bekasi," into { core: "Bekasi", lead: "", trail: "," }.
function splitPunct(text) {
  const m = text.match(/^([("'“‘]*)(.*?)([.,!?;:)"'”’…]*)$/);
  return { lead: m[1], core: m[2], trail: m[3] };
}

function isYearLike(int, prev, next) {
  if (int.length !== 4) return false;
  const v = Number(int);
  if (v < 1900 || v > 2100) return false;
  return true;
}

// dict: [{ from: "roma marigol", to: "Roma Marie Gold" }] (case-insensitive,
// may be several words). Applied before the other rules.
function applyDictionary(words, dict) {
  if (!dict || !dict.length) return words;
  const entries = dict
    .filter((d) => d && d.from && d.to != null)
    .map((d) => ({ from: d.from.trim().toUpperCase().split(/\s+/), to: String(d.to).trim() }))
    .sort((a, b) => b.from.length - a.from.length);
  const out = [];
  for (let i = 0; i < words.length;) {
    let hit = null;
    for (const e of entries) {
      if (i + e.from.length > words.length) continue;
      let ok = true;
      for (let k = 0; k < e.from.length; k++) {
        const w = splitPunct(words[i + k].text).core.toUpperCase();
        if (w !== e.from[k]) { ok = false; break; }
      }
      if (ok) { hit = e; break; }
    }
    if (!hit) { out.push(words[i]); i++; continue; }
    const first = words[i], last = words[i + hit.from.length - 1];
    const lead = splitPunct(first.text).lead, trail = splitPunct(last.text).trail;
    const toWords = hit.to ? hit.to.split(/\s+/) : [];
    const span = last.end - first.start;
    toWords.forEach((t, k) => {
      out.push({
        text: (k === 0 ? lead : '') + t + (k === toWords.length - 1 ? trail : ''),
        start: first.start + (span * k) / toWords.length,
        end: first.start + (span * (k + 1)) / toWords.length,
      });
    });
    i += hit.from.length;
  }
  return out;
}

// --- Kata ulang ------------------------------------------------------------

const PREFIXES = ['', 'BER', 'BE', 'ME', 'MEM', 'MEN', 'MENG', 'MENGE', 'MENY', 'DI', 'TER', 'SE', 'KE', 'PE', 'PER',
  'N', 'NG', 'NGE', 'NY'];
const SUFFIXES = ['', 'NYA', 'AN', 'KAN', 'IN', 'LAH', 'MU', 'KU', 'AN-NYA', 'ANNYA', 'KANNYA', 'INNYA'];
// Stutters on these are speech, not kata ulang ("GUE GUE", "YANG YANG").
const NO_REDUP = new Set(['YANG', 'DAN', 'ATAU', 'DI', 'KE', 'DARI', 'GUE', 'GUA', 'LO', 'LU', 'AKU', 'KAMU',
  'DIA', 'KITA', 'KAMI', 'MEREKA', 'INI', 'ITU', 'TAPI', 'TERUS', 'JADI', 'KAN', 'SIH', 'DEH', 'NIH', 'TUH',
  'YA', 'NGGAK', 'GAK', 'ENGGAK', 'TIDAK', 'UDAH', 'SUDAH', 'MAU', 'BISA', 'ADA', 'KALAU', 'KALO', 'PAS',
  'NAH', 'EH', 'AH', 'OH', 'HMM', 'EEE', 'EM', 'APA', 'SAMA', 'BUAT', 'UNTUK', 'KARENA', 'SOALNYA']);
// Changed-sound pairs (kata ulang berubah bunyi) that are written with a hyphen.
const PAIRS = new Set(['SAYUR MAYUR', 'BOLAK BALIK', 'LAUK PAUK', 'WARNA WARNI', 'GERAK GERIK', 'MONDAR MANDIR',
  'TEKA TEKI', 'KOCAR KACIR', 'PORAK PORANDA', 'COMPANG CAMPING', 'SERBA SERBI', 'RAMAH TAMAH', 'TINDAK TANDUK',
  'ASAL USUL', 'SIMPANG SIUR', 'TUNGGANG LANGGANG', 'HIRUK PIKUK', 'CORAT CORET', 'PONTANG PANTING',
  'LIKA LIKU', 'KELAP KELIP', 'KERLAP KERLIP', 'CARUT MARUT', 'BASA BASI', 'GONTA GANTI', 'PERNAK PERNIK',
  'SELUK BELUK', 'TETEK BENGEK', 'ALANG ALANG', 'MALU MALU', 'TERUS MENERUS',
  'TOLONG MENOLONG', 'SURAT MENYURAT', 'TARIK MENARIK', 'BANTU MEMBANTU', 'PUKUL MEMUKUL', 'TEMBAK MENEMBAK', 'KEJAR MENGEJAR', 'BALAS MEMBALAS', 'JILAT MENJILAT', 'HORMAT MENGHORMATI',
  'TUKAR MENUKAR', 'SAHUT MENYAHUT', 'TUDING MENUDING', 'SINDIR MENYINDIR', 'TAWAR MENAWAR']);

function isReduplication(aText, bText) {
  // Only when nothing separates the two words in speech or writing.
  if (/[^A-Za-z0-9]$/.test(aText) || /^[^A-Za-z0-9]/.test(bText)) return false;
  const a = splitPunct(aText).core.toUpperCase(), b = splitPunct(bText).core.toUpperCase();
  if (!/^[A-Z]+$/.test(a) || !/^[A-Z]+$/.test(b)) return false;
  if (PAIRS.has(a + ' ' + b)) return true;
  if (NO_REDUP.has(a) || NO_REDUP.has(b)) return false;
  // a = prefix + root, b = root + suffix, with a root of 3+ letters.
  for (const pre of PREFIXES) {
    if (!a.startsWith(pre)) continue;
    const root = a.slice(pre.length);
    if (root.length < 3 || !b.startsWith(root)) continue;
    const suf = b.slice(root.length);
    if (SUFFIXES.includes(suf)) return true;
  }
  return false;
}

// opts: { dictionary, censor: true, numbers: true, pronouns: true,
//         dropFinalPeriod: true }
// Returns words: { text (final, uppercase), start, end, sentenceEnd,
//                  clauseEnd, raw, flags: [] }
function applyRules(words, opts) {
  opts = Object.assign({ censor: true, numbers: true, pronouns: true }, opts || {});
  let ws = applyDictionary(words.map((w) => Object.assign({}, w)), opts.dictionary);

  // Kata ulang become one hyphenated word, so a line can never split them:
  // "lumba-" + "lumba", "pagi pagi", "bingung bingungnya", "berlari lari",
  // "sebesar besarnya", "sayur mayur".
  const joined = [];
  for (const w of ws) {
    const prev = joined[joined.length - 1];
    if (prev && /-$/.test(prev.text) && !/^-/.test(w.text)) {
      prev.text += w.text; prev.end = w.end; continue;
    }
    if (prev && opts.reduplication !== false && isReduplication(prev.text, w.text)) {
      prev.text = prev.text + '-' + w.text; prev.end = w.end; continue;
    }
    joined.push(w);
  }
  ws = joined;

  const out = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const raw = w.text;
    const p = splitPunct(raw);
    let core = p.core;
    const flags = [];
    const prevRaw = i > 0 ? ws[i - 1].text : '';
    const sentenceStart = i === 0 || /[.!?…]["'”’)]*$/.test(prevRaw);
    const upper = core.toLocaleUpperCase('id-ID');
    const nextCore = ws[i + 1] ? splitPunct(ws[i + 1].text).core.toUpperCase() : '';

    // Pronouns: only one spelling (GUE, LO).
    if (opts.pronouns && PRONOUNS[upper]) { core = PRONOUNS[upper]; }

    // Swear words, also inside words like "anjirr" or "anjing-anjing".
    if (opts.censor) {
      const base = upper.replace(/(.)\1+$/, '$1');
      const parts = base.split('-');
      if (parts.some((x) => CENSOR[x])) {
        core = parts.map((x) => (CENSOR[x] ? CENSOR[x][0] : x)).join('-');
        flags.push({ kind: 'censor', original: p.core, options: CENSOR[parts.find((x) => CENSOR[x])] });
      }
    }

    // Numbers.
    let extra = null;
    if (opts.numbers) {
      let numStr = core, percent = false;
      if (/%$/.test(numStr)) { percent = true; numStr = numStr.slice(0, -1); }
      const n = parseNumber(numStr);
      if (n) {
        const prevUp = i > 0 ? splitPunct(prevRaw).core.toUpperCase() : '';
        const isDate = MONTHS.has(nextCore) || MONTHS.has(prevUp);
        n.isYear = n.int.length === 4 && (isYearLike(n.int) || MONTHS.has(prevUp) || prevUp === 'TAHUN');
        // A capitalised word right before a number mid-sentence is usually a
        // name ("iPhone 15", "Omega 3"): keep digits.
        const prevCore = i > 0 ? splitPunct(prevRaw).core : '';
        const afterName = !sentenceStart && /[A-Z]/.test(prevCore) && !/^(Rp|RP)$/.test(prevCore);
        const value = Number(n.int);
        if (!n.dec && !isDate && !afterName && !n.isYear && (sentenceStart || (value >= 1 && value <= 9))) {
          core = terbilang(value);
        } else {
          core = formatNumber(n);
        }
        if (percent) extra = 'PERSEN';
      }
    }

    core = core.toLocaleUpperCase('id-ID');
    const trail = p.trail;
    const piece = {
      text: p.lead + core + (extra ? '' : trail),
      start: w.start, end: w.end, raw, flags,
      sentenceEnd: /[.!?…]/.test(trail),
      clauseEnd: /[,;:]/.test(trail),
    };
    out.push(piece);
    if (extra) {
      out.push({ text: extra + trail, start: w.end, end: w.end, raw: '%', flags: [],
        sentenceEnd: piece.sentenceEnd, clauseEnd: piece.clauseEnd });
      piece.sentenceEnd = false; piece.clauseEnd = false;
    }
  }
  return out;
}

module.exports = { isReduplication, applyRules, applyDictionary, terbilang, parseNumber, formatNumber, CENSOR, PRONOUNS };
