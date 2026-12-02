'use strict';
// Groups words into supers (one on-screen caption each) and breaks each into
// at most two lines, following the Suppers Rulebook:
//  - max 2 lines; longer text becomes the next supers
//  - prepositions (di, ke, dari, pada, sejak, hingga) never end a line
//  - repeated words (LUMBA-LUMBA) never split (they are one word here)
// Line width is measured with Acumin Pro Semibold Italic glyph widths.

// Advance widths in em, uppercase Acumin Pro Semibold Italic.
const EM = {"A":0.633,"B":0.642,"C":0.664,"D":0.712,"E":0.586,"F":0.565,"G":0.708,"H":0.704,"I":0.286,"J":0.356,"K":0.626,"L":0.55,"M":0.843,"N":0.72,"O":0.735,"P":0.624,"Q":0.735,"R":0.635,"S":0.594,"T":0.548,"U":0.685,"V":0.625,"W":0.894,"X":0.581,"Y":0.569,"Z":0.565,"0":0.574,"1":0.355,"2":0.521,"3":0.527,"4":0.538,"5":0.536,"6":0.554,"7":0.477,"8":0.531,"9":0.554," ":0.246,".":0.228,",":0.235,"?":0.501,"!":0.307,"-":0.37,"'":0.197,"\"":0.386,"%":0.903,":":0.271,";":0.308,"(":0.349,")":0.349,"&":0.755,"/":0.424,"@":0.96,"#":0.544,"+":0.706};
const DEFAULT_EM = 0.63;

// Kata depan: never the last word of a line (the rulebook names di, ke,
// dari, pada, sejak, hingga as examples; this is the full family, with
// the spoken forms editors hear).
const HANGING = new Set([
  'DI', 'KE', 'DARI', 'PADA', 'KEPADA', 'DARIPADA', 'SEJAK', 'HINGGA', 'SAMPAI', 'SAMPE',
  'UNTUK', 'BUAT', 'BAGI', 'DENGAN', 'DGN', 'SAMA', 'BARENG', 'BERSAMA', 'OLEH', 'TENTANG',
  'TERHADAP', 'DEMI', 'MENUJU', 'ANTARA', 'DALAM', 'ATAS', 'TANPA', 'SEPERTI', 'KAYAK', 'KEK',
  'MENURUT', 'SELAMA', 'SEKITAR', 'MENGENAI', 'MELALUI', 'LEWAT', 'VIA', 'PER', 'SEBAGAI',
  'SEPANJANG', 'ALA', 'ANTAR', 'SEANTERO', 'TERMASUK',
]);
// Words that read badly at a line end but are allowed when nothing else fits.
const WEAK_END = new Set([
  'YANG', 'DAN', 'ATAU', 'TAPI', 'TETAPI', 'NAMUN', 'KALAU', 'KALO', 'JIKA', 'KARENA', 'KARNA',
  'BIAR', 'SUPAYA', 'AGAR', 'SI', 'SANG', 'PARA', 'SEBUAH', 'SEORANG', 'SEBAB', 'SEDANGKAN',
]);

function textWidth(s) {
  let w = 0;
  for (const ch of s) w += EM[ch] != null ? EM[ch] : DEFAULT_EM;
  return w;
}

function bare(text) { return text.replace(/[^A-Z0-9-]/gi, '').toUpperCase(); }
function isHanging(w) { return HANGING.has(bare(w.text)); }
function isWeakEnd(w) { return WEAK_END.has(bare(w.text)); }
function lineWidth(words) { return textWidth(words.map((w) => w.text).join(' ')); }

// Best way to lay `words` on up to maxLines lines of width maxEm, or null.
// Prefers: no hanging preposition at a line end, a break after a comma,
// then balanced lines (a slightly shorter top line reads best).
function layout(words, maxEm, maxLines) {
  const whole = lineWidth(words);
  // Short enough to read as one line: keep it on one line.
  if (whole <= maxEm && (maxLines === 1 || words.length < 2 || whole <= maxEm * 0.7)) return [words];
  if (maxLines === 1) return null;
  let best = null, bestCost = Infinity;
  if (whole <= maxEm) { best = [words]; bestCost = 4; }
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k), b = words.slice(k);
    const wa = lineWidth(a), wb = lineWidth(b);
    if (wa > maxEm || wb > maxEm) continue;
    let cost = Math.abs(wa - wb) / maxEm * 10;
    if (wa > wb) cost += 1; // top-heavy reads worse
    if (isHanging(a[a.length - 1])) cost += 100;
    else if (isWeakEnd(a[a.length - 1])) cost += 8;
    if (a[a.length - 1].clauseEnd) cost -= 4;
    if (a[a.length - 1].sentenceEnd) cost -= 6;
    if (cost < bestCost) { bestCost = cost; best = [a, b]; }
  }
  // Only a bad line end counts against the supers as a whole, so the
  // grouping step can avoid it by choosing other supers boundaries.
  if (best) best.penalty = best.length === 2 && (isHanging(best[0][best[0].length - 1]) ? 100 : isWeakEnd(best[0][best[0].length - 1]) ? 8 : 0);
  return best;
}

// Where to end a supers, as a cost: cheap after a sentence or a pause,
// dear in the middle of a phrase ("ROMA / MARIGOLD").
function boundaryCost(w, next, opts) {
  if (!next) return 0;
  if (isHanging(w)) return 100;
  if (isWeakEnd(w)) return 8;
  const gap = next.start - w.end;
  if (w.sentenceEnd) return 0;
  if (gap > opts.pauseSec) return 0;
  if (w.clauseEnd) return 1.5;
  if (gap > 0.25) return 2.5;
  return 6;
}

// Splits words into supers with the cheapest total cost (dynamic
// programming), instead of filling each supers until it overflows.
function chunkWords(words, opts) {
  const n = words.length;
  const best = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue;
    let gapAt = -1; // index (in ws) of the word before a long pause
    for (let j = i + 1; j <= n; j++) {
      const ws = words.slice(i, j);
      // A long pause inside a supers is not allowed, except to keep a lone
      // word ("NAH," ... "VARIAN YANG PERTAMA") with its neighbour: the
      // pause may only sit right after the first or before the last word.
      if (j - i > 1) {
        const a = words[j - 2], b = words[j - 1], g = b.start - a.end;
        if (g > opts.pauseSec) {
          if (gapAt >= 0 || g > opts.bridgeSec) break;
          gapAt = j - i - 2;
        }
      }
      if (gapAt > 0 && gapAt !== ws.length - 2) break;
      const dur = ws[ws.length - 1].end - ws[0].start;
      if (j - i > 1 && dur > opts.maxDurSec) break;
      const lines = layout(ws, opts.maxEm, opts.maxLines);
      if (!lines) { if (j - i > 1) break; }
      let cost = 3; // each supers costs a little, so they don't get tiny
      cost += boundaryCost(ws[ws.length - 1], words[j], opts);
      // A sentence ending inside a supers: tolerable only when the next
      // sentence starts its own line ("ASSALAMUALAIKUM. / HAI, BUN").
      const top = lines && lines.length === 2 ? lines[0].length : -1;
      for (let k = 0; k < ws.length - 1; k++) {
        if (ws[k].sentenceEnd) cost += (k === top - 1 && ws.length - 1 - k <= 4) ? 3.5 : 9;
      }
      if (dur < 0.7 && j < n) cost += 2;   // too quick to read
      if (ws.length === 1 && n > 1) cost += opts.loneWordCost; // "NAH," on its own
      if (gapAt >= 0) cost += 2;
      if (lines && lines.length === 2) cost += 0.5;
      if (lines && lines.penalty) cost += lines.penalty;
      if (cost + best[i] < best[j]) { best[j] = cost + best[i]; from[j] = i; }
    }
  }
  const chunks = [];
  for (let j = n; j > 0; j = from[j]) chunks.unshift(words.slice(from[j], j));
  return chunks;
}

// opts: { maxEm (line width in em), maxLines (1|2), pauseSec, maxDurSec,
//         minDurSec, holdSec }
function segment(words, opts) {
  opts = Object.assign({ maxEm: 12.5, maxLines: 2, pauseSec: 0.6, maxDurSec: 5, minDurSec: 0.6, holdSec: 0.35,
    bridgeSec: 1.5, loneWordCost: 15 }, opts || {});
  const chunks = chunkWords(words, opts);

  // Timing.
  const supers = chunks.map((ws, idx) => {
    const lines = layout(ws, opts.maxEm, opts.maxLines) || [ws];
    return {
      id: idx + 1,
      start: ws[0].start,
      end: ws[ws.length - 1].end,
      lines: lines.map((l) => l.map((w) => w.text).join(' ')),
      words: ws,
      director: false,
      flags: ws.reduce((a, w) => a.concat(w.flags || []), []),
    };
  });
  for (let i = 0; i < supers.length; i++) {
    const s = supers[i], next = supers[i + 1];
    let end = s.end + opts.holdSec;
    if (end - s.start < opts.minDurSec) end = s.start + opts.minDurSec;
    if (next) {
      if (next.start - end < 0.3) end = next.start; // no flicker between supers
      end = Math.min(end, next.start);
    }
    s.end = Math.max(end, s.start + 0.1);
  }
  return supers;
}

// Re-lay a supers after the editor changes its text in the review list.
// A "\n" in `text` is a line break the editor typed (Shift+Enter): those
// lines are kept as they are and only checked against the limits.
function relayout(text, opts) {
  opts = Object.assign({ maxEm: 12.5, maxLines: 2 }, opts || {});
  const manual = String(text).split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (manual.length > 1) {
    const fits = manual.length <= opts.maxLines && manual.every((l) => textWidth(l) <= opts.maxEm);
    return { lines: manual, fits, manual: true };
  }
  const words = text.trim().split(/\s+/).filter(Boolean).map((t) => ({ text: t, clauseEnd: /[,;:]$/.test(t), sentenceEnd: /[.!?]$/.test(t) }));
  if (!words.length) return { lines: [], fits: true };
  const l = layout(words, opts.maxEm, opts.maxLines);
  if (l) return { lines: l.map((x) => x.map((w) => w.text).join(' ')), fits: true };
  return { lines: [words.map((w) => w.text).join(' ')], fits: false };
}

module.exports = { segment, relayout, layout, textWidth, HANGING, WEAK_END };
