'use strict';
// Rebuilds what the timeline sounds like, as 16 kHz mono PCM: every audio
// clip is decoded from its source file with ffmpeg and laid at its place on
// the timeline. No render or export from the editing app is needed, and
// source media is only read.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const RATE = 16000;

function decode(ffmpeg, clip) {
  return new Promise((resolve, reject) => {
    const dur = Math.max(0, clip.end - clip.start);
    const args = ['-v', 'error', '-nostdin'];
    if (clip.inPoint > 0) args.push('-ss', clip.inPoint.toFixed(3));
    args.push('-t', dur.toFixed(3), '-i', clip.path, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-');
    const p = spawn(ffmpeg, args, { windowsHide: true });
    const out = [], err = [];
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => err.push(c));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`Audio "${path.basename(clip.path)}" tidak bisa dibaca: ${Buffer.concat(err).toString('utf8').slice(-300)}`));
    });
  });
}

// clips: [{ path, start, end, inPoint, gain? }] in timeline seconds.
// Returns { file, duration, offset } where offset is the timeline time of
// sample 0 (audio before the first clip is skipped).
async function buildTimelineWav(ffmpeg, clips, opts) {
  opts = opts || {};
  const usable = clips.filter((c) => c.path && c.end > c.start);
  if (!usable.length) throw new Error('Tidak ada klip audio di timeline.');

  const from = opts.rangeStart != null ? opts.rangeStart : Math.min.apply(null, usable.map((c) => c.start));
  const to = opts.rangeEnd != null ? opts.rangeEnd : Math.max.apply(null, usable.map((c) => c.end));
  const total = Math.ceil((to - from) * RATE);
  if (total <= 0) throw new Error('Rentang timeline kosong.');
  const mix = new Float32Array(total);

  let done = 0;
  const queue = usable.slice();
  async function worker() {
    while (queue.length) {
      const c0 = queue.shift();
      // Clip to the requested range.
      const start = Math.max(c0.start, from), end = Math.min(c0.end, to);
      if (end <= start) { done++; continue; }
      const c = Object.assign({}, c0, { start, end, inPoint: (c0.inPoint || 0) + (start - c0.start) });
      const pcm = await decode(ffmpeg, c);
      const gain = c.gain != null ? c.gain : 1;
      const at = Math.round((c.start - from) * RATE);
      const n = Math.min(pcm.length >> 1, total - at);
      for (let i = 0; i < n; i++) mix[at + i] += (pcm.readInt16LE(i * 2) / 32768) * gain;
      done++;
      if (opts.onProgress) opts.onProgress(done / usable.length);
    }
  }
  await Promise.all([worker(), worker(), worker()]);

  // Keep overlapping clips from clipping.
  let peak = 0;
  for (let i = 0; i < total; i++) { const a = Math.abs(mix[i]); if (a > peak) peak = a; }
  const scale = peak > 1 ? 1 / peak : 1;

  const buf = Buffer.alloc(44 + total * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) {
    const v = Math.max(-1, Math.min(1, mix[i] * scale));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  const dir = opts.tmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'autosupers-'));
  const file = path.join(dir, 'timeline.wav');
  fs.writeFileSync(file, buf);
  return { file, dir, duration: total / RATE, offset: from };
}

module.exports = { buildTimelineWav, RATE };
