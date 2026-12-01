'use strict';
// AutoSupers engine, shared by the Premiere panel and the CLI.
//   timeline audio -> Whisper words -> Suppers rules -> supers with lines

const fs = require('fs');
const path = require('path');
const tools = require('./tools');
const { buildTimelineWav } = require('./audio');
const { transcribe } = require('./transcribe');
const { applyRules } = require('./rules');
const { segment, relayout, textWidth } = require('./segment');
const update = require('./update');

const DEFAULTS = {
  language: 'id',
  maxLines: 2,
  fontSize: 70,          // Premiere vertikal: Sub 70 (Suppers Rulebook)
  frameWidth: 1080,
  widthPct: 82,          // usable line width, % of frame width
  pauseSec: 0.6,
  maxDurSec: 5,
  minDurSec: 0.6,
  holdSec: 0.35,
  censor: true,
  numbers: true,
  pronouns: true,
  dropFinalPeriod: true,
  dictionary: [],        // [{ from, to }]
};

function segOpts(s) {
  return {
    maxEm: (s.frameWidth * s.widthPct / 100) / s.fontSize,
    maxLines: s.maxLines, pauseSec: s.pauseSec, maxDurSec: s.maxDurSec,
    minDurSec: s.minDurSec, holdSec: s.holdSec,
  };
}

// Whisper takes a prompt as a spelling hint: the dictionary's targets.
// Left empty otherwise: any prompt also nudges punctuation style (a short
// casual sentence turned every period into "!").
function promptFor(s) {
  const names = (s.dictionary || []).map((d) => d.to).filter(Boolean).slice(0, 40);
  return names.length ? names.join(', ') : '';
}

function finish(supers, s) {
  for (const x of supers) {
    if (s.dropFinalPeriod && x.lines.length) {
      const i = x.lines.length - 1;
      x.lines[i] = x.lines[i].replace(/\.+$/, '');
    }
    x.text = x.lines.join('\n');
    delete x.words;
  }
  return supers;
}

// From already-transcribed words (also used by tests).
function buildSupers(words, settings) {
  const s = Object.assign({}, DEFAULTS, settings || {});
  const ruled = applyRules(words, s);
  return finish(segment(ruled, segOpts(s)), s);
}

// clips: [{ path, start, end, inPoint }] timeline seconds.
// onStep(label, fraction) reports progress.
async function run(clips, settings, ctx) {
  ctx = ctx || {};
  const s = Object.assign({}, DEFAULTS, settings || {});
  const t = ctx.tools || tools.locate(ctx.root);
  const miss = tools.missing(t);
  if (miss.length) throw new Error('Belum terpasang: ' + miss.join(', ') + '. Jalankan installer AutoSupers lagi.');
  const step = ctx.onStep || function () {};

  step('Membaca audio timeline', 0);
  const wav = await buildTimelineWav(t.ffmpeg, clips, {
    rangeStart: ctx.rangeStart, rangeEnd: ctx.rangeEnd, projectPath: ctx.projectPath,
    onProgress: (f) => step('Membaca audio timeline', f),
  });
  try {
    step('Mendengarkan dialog', 0);
    const words = await transcribe(wav.file, {
      whisper: t.whisper, model: t.model, language: s.language, vad: s.vad === false ? null : t.vad,
      prompt: promptFor(s), offset: wav.offset,
      threads: ctx.threads || Math.max(2, Math.min(8, require('os').cpus().length - 2)),
      onProgress: (f) => step('Mendengarkan dialog', f),
    });
    step('Menyusun supers', 1);
    const supers = buildSupers(words, s);
    return { supers, words, duration: wav.duration, offset: wav.offset, missing: wav.missing };
  } finally {
    try { fs.rmSync(wav.dir, { recursive: true, force: true }); } catch (e) { /* temp only */ }
  }
}

function toSrt(supers) {
  const ts = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s2 = Math.floor(ms / 1000) % 60;
    const pad = (n, l) => String(n).padStart(l || 2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s2)},${pad(ms % 1000, 3)}`;
  };
  return supers.map((x, i) => `${i + 1}\n${ts(x.start)} --> ${ts(x.end)}\n${x.lines.join('\n')}\n`).join('\n');
}

module.exports = {
  DEFAULTS, run, buildSupers, toSrt, relayout: (text, settings) => relayout(text, segOpts(Object.assign({}, DEFAULTS, settings || {}))),
  textWidth, tools,
  checkForUpdate: update.checkForUpdate, applyUpdate: update.applyUpdate, readInstalledVersion: update.readInstalledVersion,
};
