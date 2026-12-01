'use strict';
// A Premiere project carries absolute media paths from the computer it was
// last saved on ("/Volumes/Macintosh HD/Users/a/Downloads/x.mov" or
// "D:\Footage\x.mov"). Opened on another laptop, Premiere may still play the
// clip (it relinks by relative path) while reporting the old path. This
// finds the same file here: the path's trailing folders are tried under the
// project folder and its parents, every mounted drive, and the home folder.

const fs = require('fs');
const os = require('os');
const path = require('path');

const cache = new Map();

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch (e) { return false; }
}

function roots(projectPath) {
  const out = [];
  const add = (p) => { if (p && !out.includes(p)) out.push(p); };
  if (projectPath) {
    let d = path.dirname(projectPath);
    for (let i = 0; i < 5; i++) { add(d); const up = path.dirname(d); if (up === d) break; d = up; }
  }
  if (process.platform === 'win32') {
    for (let c = 67; c <= 90; c++) { const drive = String.fromCharCode(c) + ':\\'; if (fs.existsSync(drive)) add(drive); }
  } else {
    try { for (const v of fs.readdirSync('/Volumes')) add(path.join('/Volumes', v)); } catch (e) { /* not macOS */ }
  }
  add(os.homedir());
  return out;
}

// Returns a path that exists on this computer, or null.
function locateMedia(original, projectPath) {
  if (!original) return null;
  if (isFile(original)) return original;
  const key = original + '|' + (projectPath || '');
  if (cache.has(key)) return cache.get(key);
  // Folder names from the end: [..., "Downloads", "x.mov"]. Drive letters
  // and Mac volume names are dropped from the front.
  const parts = original.split(/[\\/]+/).filter((p) => p && !/^[A-Za-z]:$/.test(p));
  let found = null;
  // The longest trailing match wins: "Project/Footage/x.mov" beats "x.mov".
  outer:
  for (let k = Math.min(parts.length, 8); k >= 1; k--) {
    const tail = parts.slice(-k);
    for (const r of roots(projectPath)) {
      const cand = path.join(r, ...tail);
      if (isFile(cand)) { found = cand; break outer; }
    }
  }
  // Last resort: the file name anywhere under the project folder (and its
  // parent), a few levels deep. Footage usually travels with the project.
  if (!found && projectPath) {
    const name = parts[parts.length - 1];
    const base = path.dirname(projectPath);
    found = findByName(base, name, 5) || findByName(path.dirname(base), name, 4);
  }
  cache.set(key, found);
  return found;
}

function findByName(dir, name, depth, budget) {
  budget = budget || { left: 20000 };
  if (depth < 0 || budget.left <= 0) return null;
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  budget.left -= ents.length;
  const lower = name.toLowerCase();
  for (const e of ents) if (e.isFile() && e.name.toLowerCase() === lower) return path.join(dir, e.name);
  for (const e of ents) {
    if (!e.isDirectory() || e.name.startsWith('.') || /^(node_modules|\$RECYCLE\.BIN|System Volume Information)$/i.test(e.name)) continue;
    const hit = findByName(path.join(dir, e.name), name, depth - 1, budget);
    if (hit) return hit;
  }
  return null;
}

module.exports = { locateMedia };
