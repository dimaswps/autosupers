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

// Set the text of a MOGRT clip: Premiere-made templates hold a JSON blob
// with textEditValue, After Effects ones take the plain string.
function as_setMgtText(item, text) {
  var comp = item.getMGTComponent();
  if (!comp) return false;
  for (var i = 0; i < comp.properties.numItems; i++) {
    var prop = comp.properties[i];
    var v;
    try { v = prop.getValue(); } catch (e) { continue; }
    if (typeof v !== 'string') continue;
    if (v.indexOf('textEditValue') >= 0) {
      var obj = eval('(' + v + ')');
      obj.textEditValue = text;
      var parts = [];
      for (var k in obj) {
        if (!obj.hasOwnProperty(k)) continue;
        parts.push(as_q(k) + ':' + as_ser(obj[k]));
      }
      prop.setValue('{' + parts.join(',') + '}', true);
      return true;
    }
    if (i === 0 || /text|teks|supers/i.test(prop.displayName)) { prop.setValue(text, true); return true; }
  }
  return false;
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
  var done = 0, textFail = 0;
  for (var i = 0; i < plan.supers.length; i++) {
    var s = plan.supers[i];
    var mg = s.director && plan.mogrtDirector && new File(plan.mogrtDirector).exists ? plan.mogrtDirector : plan.mogrt;
    var a = as_snap(s.start, fps), b = as_snap(s.end, fps);
    if (b <= a) b = a + 1 / fps;
    var item = seq.importMGT(mg, String(Math.round(a * TICKS)), track, aTrack);
    if (!item) continue;
    var t = new Time(); t.seconds = b;
    item.end = t;
    if (!as_setMgtText(item, s.text.replace(/\n/g, '\r'))) textFail++;
    done++;
  }
  return 'OK:{"inserted":' + done + ',"track":' + (track + 1) + ',"textFail":' + textFail + '}';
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
