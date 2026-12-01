'use strict';
// Speech to text with whisper.cpp, run locally. Produces words with start
// and end times (seconds), using DTW token timing for accuracy.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// opts: { whisper, model, vad?, language?, prompt?, threads?, onProgress? }
function runWhisper(wavFile, opts) {
  return new Promise((resolve, reject) => {
    const outBase = wavFile.replace(/\.wav$/i, '');
    const args = [
      '-m', opts.model, '-f', wavFile,
      '-l', opts.language || 'id',
      '-ml', '1', '-sow',        // one word per segment
      '-ojf', '-of', outBase,    // full JSON with token timing
      '-nfa', '-dtw', 'large.v3.turbo',
      '-pp', '-np',
      '-t', String(opts.threads || 4),
    ];
    if (opts.prompt) args.push('--prompt', opts.prompt);
    // Voice detection skips music and silence, where Whisper otherwise
    // invents words ("Terima kasih." at the end of a video).
    if (opts.vad) args.push('--vad', '-vm', opts.vad);
    const p = spawn(opts.whisper, args, { windowsHide: true });
    let errTail = '';
    p.stderr.on('data', (c) => {
      const s = c.toString('utf8');
      errTail = (errTail + s).slice(-2000);
      const m = s.match(/progress\s*=\s*(\d+)%/g);
      if (m && opts.onProgress) opts.onProgress(Number(m[m.length - 1].match(/(\d+)/)[1]) / 100);
    });
    p.stdout.on('data', () => {});
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error('Whisper gagal (kode ' + code + '): ' + errTail.slice(-400)));
      try {
        const json = JSON.parse(fs.readFileSync(outBase + '.json', 'utf8'));
        resolve(json);
      } catch (e) {
        reject(new Error('Hasil Whisper tidak terbaca: ' + e.message));
      }
    });
  });
}

const SPECIAL = /^\[_?[A-Z_0-9]+_?\]$/;

// Whisper JSON (one word per segment) -> [{ text, start, end }]
function wordsFromJson(json, offset) {
  offset = offset || 0;
  const segs = (json.transcription || []).filter((s) => s.text && s.text.trim());
  const words = [];
  for (const s of segs) {
    const text = s.text.trim();
    // Non-speech markers like [MUSIK], (tertawa), *applause*.
    if (/^[\[(*♪].*[\])*♪]$/.test(text) || /^[♪*]+$/.test(text)) continue;
    const toks = (s.tokens || []).filter((t) => !SPECIAL.test(t.text) && t.t_dtw != null && t.t_dtw >= 0);
    const segFrom = s.offsets.from / 1000, segTo = s.offsets.to / 1000;
    let start = toks.length ? toks[0].t_dtw / 100 : segFrom;
    let lastTok = toks.length ? toks[toks.length - 1].t_dtw / 100 : segTo;
    words.push({ text, start, lastTok, segTo });
  }
  // A word ends where the next begins, unless there's a pause.
  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1];
    let end = Math.max(w.lastTok + 0.12, w.start + 0.12);
    if (next) {
      if (next.start - end < 0.25) end = next.start;
      end = Math.min(end, next.start);
    } else {
      end = Math.max(end, Math.min(w.segTo, w.start + 1.5));
    }
    w.end = Math.max(end, w.start + 0.04);
  }
  return words.map((w) => ({ text: w.text, start: w.start + offset, end: w.end + offset }));
}

async function transcribe(wavFile, opts) {
  const json = await runWhisper(wavFile, opts);
  return wordsFromJson(json, opts.offset || 0);
}

module.exports = { transcribe, wordsFromJson, runWhisper };
