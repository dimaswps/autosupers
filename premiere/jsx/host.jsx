// ExtendScript side of the AutoSupers panel (runs inside Premiere Pro).
// Results go back to the panel as strings: "OK:<json or text>" or "ERR:...".
// ExtendScript has no JSON object, so results are built by hand and input
// files (written by the panel) are read with eval.

var TICKS = 254016000000;

function as_q(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';
}
function as_readJson(path) {
  var f = new File(path);
  f.encoding = 'UTF-8';
  if (!f.open('r')) return null;
  var s = f.read();
  f.close();
  return eval('(' + s + ')');
}
function as_seq() { return app.project ? app.project.activeSequence : null; }

function as_fps(seq) {
  var tb = Number(seq.timebase); // ticks per frame
  return tb > 0 ? TICKS / tb : 30;
}

// Track has a clip overlapping [a, b) seconds.
function as_busy(track, a, b) {
  for (var i = 0; i < track.clips.numItems; i++) {
    var c = track.clips[i];
    if (c.start.seconds < b && c.end.seconds > a) return true;
  }
  return false;
}

function autosupers_seqInfo() {
  var seq = as_seq();
  if (!seq) return 'ERR:Buka sequence dulu di timeline.';
  var a = [], v = [];
  for (var i = 0; i < seq.audioTracks.numTracks; i++) {
    var t = seq.audioTracks[i];
    a.push('{"index":' + i + ',"name":' + as_q(t.name) + ',"muted":' + (t.isMuted() ? 'true' : 'false') + ',"clips":' + t.clips.numItems + '}');
  }
  for (var j = 0; j < seq.videoTracks.numTracks; j++) {
    var vt = seq.videoTracks[j];
    v.push('{"index":' + j + ',"name":' + as_q(vt.name) + ',"clips":' + vt.clips.numItems + '}');
  }
  var inP = 0, outP = 0;
  try { inP = Number(seq.getInPointAsTime().seconds); outP = Number(seq.getOutPointAsTime().seconds); } catch (e) {}
  return 'OK:{"name":' + as_q(seq.name) + ',"id":' + as_q(seq.sequenceID) +
    ',"width":' + seq.frameSizeHorizontal + ',"height":' + seq.frameSizeVertical +
    ',"fps":' + as_fps(seq) + ',"end":' + Number(seq.end) / TICKS +
    ',"inPoint":' + inP + ',"outPoint":' + outP +
    ',"audioTracks":[' + a.join(',') + '],"videoTracks":[' + v.join(',') + ']}';
}

// Audio clips on the chosen tracks ("0,2"), or every unmuted track ("").
function autosupers_audioClips(trackCsv) {
  var seq = as_seq();
  if (!seq) return 'ERR:Buka sequence dulu di timeline.';
  var want = {};
  var all = !trackCsv;
  if (!all) { var parts = trackCsv.split(','); for (var p = 0; p < parts.length; p++) want[Number(parts[p])] = true; }
  var out = [], speedWarn = 0;
  for (var i = 0; i < seq.audioTracks.numTracks; i++) {
    var t = seq.audioTracks[i];
    if (all ? t.isMuted() : !want[i]) continue;
    for (var k = 0; k < t.clips.numItems; k++) {
      var c = t.clips[k];
      if (c.disabled) continue;
      var pi = c.projectItem;
      if (!pi) continue;
      var path = pi.getMediaPath ? pi.getMediaPath() : '';
      if (!path) continue;
      var speed = 1;
      try { speed = c.getSpeed(); } catch (e) {}
      if (Math.abs(speed - 1) > 0.001) { speedWarn++; continue; }
      var offline = false;
      try { offline = pi.isOffline(); } catch (e) {}
      out.push('{"path":' + as_q(path) + ',"start":' + c.start.seconds + ',"end":' + c.end.seconds + ',"inPoint":' + c.inPoint.seconds + ',"offline":' + (offline ? 'true' : 'false') + '}');
    }
  }
  var proj = app.project && app.project.path ? new File(app.project.path).fsName : '';
  return 'OK:{"clips":[' + out.join(',') + '],"skippedSpeed":' + speedWarn + ',"projectPath":' + as_q(proj) + '}';
}

function autosupers_seek(sec) {
  var seq = as_seq();
  if (!seq) return 'ERR:';
  seq.setPlayerPosition(String(Math.round(Number(sec) * TICKS)));
  return 'OK:';
}

// Lowest video track with nothing between a and b, adding one if needed.
function as_freeVideoTrack(seq, a, b) {
  for (var i = 0; i < seq.videoTracks.numTracks; i++) {
    if (!as_busy(seq.videoTracks[i], a, b)) {
      // Above every track that holds footage in this range, so supers sit on top.
      var above = true;
      for (var j = i + 1; j < seq.videoTracks.numTracks; j++) if (as_busy(seq.videoTracks[j], a, b)) above = false;
      if (above) return i;
    }
  }
  app.enableQE();
  var n = seq.videoTracks.numTracks;
  qe.project.getActiveSequence().addTracks(1, n, 0, 0, 0, 0, 0);
  seq = as_seq();
  return seq.videoTracks.numTracks > n ? n : -1;
}

function as_snap(sec, fps) { return Math.round(sec * fps) / fps; }

// Set the text of a MOGRT clip and read it back to be sure it took.
// Premiere-made templates hold a JSON blob: textEditValue plus per-run style
// arrays whose lengths (fontTextRunLength) describe the OLD text; if those
// are left alone Premiere ignores the new text. All runs collapse to the
// first one's style, covering the whole new text. After Effects templates
// take the plain string.
// Returns '' on success, or a short diagnosis.
function as_mgtTextProps(comp) {
  var json = [], plain = [];
  for (var i = 0; i < comp.properties.numItems; i++) {
    var prop = comp.properties[i], v;
    try { v = prop.getValue(); } catch (e) { continue; }
    if (typeof v !== 'string') continue;
    if (v.indexOf('textEditValue') >= 0) json.push(prop);
    else if (!/^\s*[\[{]/.test(v)) plain.push(prop);
  }
  return { json: json, plain: plain };
}
function as_textOf(prop) {
  var v = prop.getValue();
  if (typeof v === 'string' && v.indexOf('textEditValue') >= 0) {
    try { return eval('(' + v + ')').textEditValue; } catch (e) { return null; }
  }
  return v;
}
function as_same(a, b) { return String(a).replace(/[\r\n]+/g, '\n') === String(b).replace(/[\r\n]+/g, '\n'); }

function as_setMgtText(item, text) {
  var comp = item.getMGTComponent();
  if (!comp) return 'Klip ini bukan MOGRT (getMGTComponent kosong).';
  var props = as_mgtTextProps(comp);
  if (props.json.length) {
    var prop = props.json[0];
    var obj = eval('(' + prop.getValue() + ')');
    obj.textEditValue = text;
    for (var k in obj) {
      if (!obj.hasOwnProperty(k)) continue;
      if (k === 'fontTextRunLength') obj[k] = [text.length];
      else if (obj[k] instanceof Array && obj[k].length > 1 && /^font/.test(k)) obj[k] = [obj[k][0]];
    }
    prop.setValue(as_ser(obj), true);
    if (as_same(as_textOf(prop), text)) return '';
    // Some versions want only the text keys.
    prop.setValue(as_ser({ textEditValue: text, fontTextRunLength: [text.length] }), true);
    if (as_same(as_textOf(prop), text)) return '';
    return 'Kolom "' + prop.displayName + '" menolak teks baru. Isi: ' + String(prop.getValue()).slice(0, 220);
  }
  if (props.plain.length) {
    var p = props.plain[0];
    p.setValue(text, true);
    if (as_same(as_textOf(p), text)) return '';
    return 'Kolom "' + p.displayName + '" menolak teks baru.';
  }
  var names = [];
  for (var i = 0; i < comp.properties.numItems; i++) names.push(comp.properties[i].displayName);
  return 'Template tidak punya kolom teks yang bisa diedit. Kolom yang ada: ' + (names.join(', ') || '(tidak ada)') +
    '. Saat membuat MOGRT, pastikan teksnya masih layer teks (bukan di-render jadi gambar).';
}

// The TrackItem importMGT returns is sometimes not editable yet; the same
// clip fetched again from the track is.
function as_clipAt(track, startSec) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < track.clips.numItems; i++) {
    var d = Math.abs(track.clips[i].start.seconds - startSec);
    if (d < bestD) { bestD = d; best = track.clips[i]; }
  }
  return bestD < 0.02 ? best : null;
}
function as_ser(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return as_q(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(as_ser(v[i])); return '[' + a.join(',') + ']'; }
  var p = [];
  for (var k in v) if (v.hasOwnProperty(k)) p.push(as_q(k) + ':' + as_ser(v[k]));
  return '{' + p.join(',') + '}';
}

// plan file: { supers: [{ start, end, text, director }], mogrt, mogrtDirector }
function autosupers_insertMogrt(planPath) {
  var seq = as_seq();
  if (!seq) return 'ERR:Buka sequence dulu di timeline.';
  var plan = as_readJson(planPath);
  if (!plan || !plan.supers || !plan.supers.length) return 'ERR:Tidak ada supers untuk dimasukkan.';
  if (!new File(plan.mogrt).exists) return 'ERR:Template MOGRT tidak ditemukan: ' + plan.mogrt;
  var fps = as_fps(seq);
  var first = plan.supers[0].start, last = plan.supers[plan.supers.length - 1].end;
  var track = as_freeVideoTrack(seq, first, last);
  if (track < 0) return 'ERR:Tidak bisa menambah video track baru.';
  var aTrack = seq.audioTracks.numTracks - 1;
  var done = 0, textFail = 0, diag = '';
  for (var i = 0; i < plan.supers.length; i++) {
    var s = plan.supers[i];
    var mg = s.director && plan.mogrtDirector && new File(plan.mogrtDirector).exists ? plan.mogrtDirector : plan.mogrt;
    var a = as_snap(s.start, fps), b = as_snap(s.end, fps);
    if (b <= a) b = a + 1 / fps;
    var item = seq.importMGT(mg, String(Math.round(a * TICKS)), track, aTrack);
    if (!item) continue;
    seq = as_seq();
    var clip = as_clipAt(seq.videoTracks[track], a) || item;
    var problem = '';
    try { problem = as_setMgtText(clip, s.text.replace(/\n/g, '\r')); } catch (e) { problem = 'Error: ' + e.message; }
    if (problem && clip !== item) {
      try { problem = as_setMgtText(item, s.text.replace(/\n/g, '\r')); } catch (e2) { /* keep first diagnosis */ }
    }
    var t = new Time(); t.seconds = b;
    clip.end = t;
    if (problem) { textFail++; if (!diag) diag = problem; }
    done++;
  }
  return 'OK:{"inserted":' + done + ',"track":' + (track + 1) + ',"textFail":' + textFail + ',"diag":' + as_q(diag) + '}';
}

// Current text of a MOGRT clip, or null when it has no editable text.
function as_mgtText(clip) {
  var comp = clip.getMGTComponent ? clip.getMGTComponent() : null;
  if (!comp) return null;
  var props = as_mgtTextProps(comp);
  // No chained ?: (ExtendScript parses it wrongly).
  if (props.json.length) return as_textOf(props.json[0]);
  if (props.plain.length) return as_textOf(props.plain[0]);
  return null;
}

// One supers edited in Review after it was placed: change the text of that
// clip only. Found by its current text (oldText) nearest to `start`; when the
// text was changed by hand in Premiere, by a clip starting at `start`.
// file: { start, oldText, text }
function autosupers_updateMogrt(path) {
  var seq = as_seq();
  if (!seq) return 'ERR:Buka sequence dulu di timeline.';
  var job = as_readJson(path);
  if (!job) return 'ERR:Data supers tidak terbaca.';
  var oldText = job.oldText.replace(/\n/g, '\r'), half = 0.5 / as_fps(seq);
  var byText = null, byTextD = 1e9, byTime = null;
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var tr = seq.videoTracks[t];
    for (var i = 0; i < tr.clips.numItems; i++) {
      var c = tr.clips[i], txt;
      try { txt = as_mgtText(c); } catch (e) { txt = null; }
      if (txt === null) continue;
      var d = Math.abs(c.start.seconds - job.start);
      if (as_same(txt, oldText) && d < byTextD) { byText = c; byTextD = d; }
      if (d <= half && !byTime) byTime = c;
    }
  }
  var clip = byText || byTime;
  if (!clip) return 'ERR:Supers ini tidak ketemu di timeline (mungkin sudah dihapus atau digeser). Masukkan ulang atau edit langsung di Premiere.';
  var problem = as_setMgtText(clip, job.text.replace(/\n/g, '\r'));
  if (problem) return 'ERR:' + problem;
  return 'OK:{"start":' + clip.start.seconds + '}';
}

// Caption mode: one SRT per caption track (talent, director).
function autosupers_insertCaptions(planPath) {
  var seq = as_seq();
  if (!seq) return 'ERR:Buka sequence dulu di timeline.';
  var plan = as_readJson(planPath);
  var bin = null, root = app.project.rootItem;
  for (var i = 0; i < root.children.numItems; i++) {
    if (root.children[i].name === 'AutoSupers' && root.children[i].type === ProjectItemType.BIN) bin = root.children[i];
  }
  if (!bin) bin = root.createBin('AutoSupers');
  var made = [];
  for (var k = 0; k < plan.srt.length; k++) {
    var path = plan.srt[k];
    var before = bin.children.numItems;
    app.project.importFiles([path], true, bin, false);
    var item = null;
    for (var j = bin.children.numItems - 1; j >= 0; j--) {
      if (bin.children[j].getMediaPath && bin.children[j].getMediaPath() === path) { item = bin.children[j]; break; }
    }
    if (!item && bin.children.numItems > before) item = bin.children[bin.children.numItems - 1];
    if (!item) return 'ERR:File caption tidak bisa diimpor.';
    var zero = new Time(); zero.seconds = 0;
    seq.createCaptionTrack(item, 0, Sequence.CAPTION_FORMAT_SUBTITLE);
    made.push(as_q(item.name));
  }
  return 'OK:{"tracks":[' + made.join(',') + ']}';
}

function autosupers_projectFolder() {
  if (!app.project || !app.project.path) return '';
  var f = new File(app.project.path);
  return f.parent ? f.parent.fsName : '';
}
