'use strict';
// Finds the external programs and model files AutoSupers runs on:
// ffmpeg (decodes audio), whisper-cli (speech to text) and the Whisper
// models, which live outside the panel so updates don't re-download them.

const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';

const MODEL_FILE = 'ggml-large-v3-turbo-q5_0.bin';
const VAD_FILE = 'ggml-silero-v5.1.2.bin';
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + MODEL_FILE;
const VAD_URL = 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/' + VAD_FILE;
const MODEL_SHA256 = '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2';

function dataDir() {
  if (IS_WIN) return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'AutoSupers');
  return path.join(os.homedir(), 'Library', 'Application Support', 'AutoSupers');
}

function modelDir() { return path.join(dataDir(), 'models'); }

function platformTag() {
  if (IS_WIN) return 'win-x64';
  return process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
}

function searchDirs(extraDirs) {
  const dirs = [];
  for (const d of extraDirs || []) if (d) dirs.push(d);
  if (IS_WIN) {
    dirs.push('C:\\ffmpeg\\bin', 'C:\\Program Files\\ffmpeg\\bin');
    const local = process.env.LOCALAPPDATA;
    if (local) dirs.push(path.join(local, 'Microsoft', 'WinGet', 'Links'));
  } else {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin');
  }
  for (const d of (process.env.PATH || '').split(path.delimiter)) if (d) dirs.push(d);
  return dirs;
}

// root: the AutoSupers folder (panel or repo), whose bin/ may carry its own
// whisper-cli and ffmpeg.
function locate(root, extraDirs) {
  const own = root ? [path.join(root, 'bin', platformTag()), path.join(root, 'bin')] : [];
  const dirs = own.concat(searchDirs(extraDirs));
  const find = (name) => {
    for (const d of dirs) {
      const p = path.join(d, name + EXE);
      if (fs.existsSync(p)) return p;
    }
    return null;
  };
  const model = path.join(modelDir(), MODEL_FILE);
  const vad = path.join(modelDir(), VAD_FILE);
  return {
    ffmpeg: find('ffmpeg'),
    whisper: find('whisper-cli'),
    model: fs.existsSync(model) ? model : null,
    vad: fs.existsSync(vad) ? vad : null,
    modelPath: model,
    vadPath: vad,
  };
}

// What is still missing, in words an editor understands.
function missing(t) {
  const out = [];
  if (!t.ffmpeg) out.push('ffmpeg');
  if (!t.whisper) out.push('mesin Whisper (whisper-cli)');
  if (!t.model) out.push('model suara Whisper');
  return out;
}

module.exports = {
  locate, missing, dataDir, modelDir, platformTag,
  MODEL_FILE, MODEL_URL, MODEL_SHA256, VAD_FILE, VAD_URL,
};
