#!/usr/bin/env node
'use strict';
// Test the engine without Premiere:
//   node cli/autosupers.js video.mp4 [--srt out.srt] [--json out.json]

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const engine = require('../core');

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--') && !/\.(srt|json)$/i.test(a));
  if (!file) { console.error('Pakai: node cli/autosupers.js video.mp4 [--srt out.srt] [--json out.json]'); process.exit(1); }
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const root = path.join(__dirname, '..');
  const t = engine.tools.locate(root);
  const pr = spawnSync(t.ffmpeg.replace(/ffmpeg$/, 'ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const dur = Number(String(pr.stdout).trim());
  const t0 = Date.now();
  const res = await engine.run([{ path: path.resolve(file), start: 0, end: dur, inPoint: 0 }], {}, {
    root,
    onStep: (label, f) => process.stderr.write(`\r${label} ${Math.round(f * 100)}%   `),
  });
  process.stderr.write(`\nSelesai dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik, ${res.supers.length} supers.\n`);
  const srt = engine.toSrt(res.supers);
  if (opt('--srt')) fs.writeFileSync(opt('--srt'), srt);
  if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(res, null, 2));
  if (!opt('--srt') && !opt('--json')) process.stdout.write(srt);
}

main().catch((e) => { console.error('\n' + e.message); process.exit(1); });
