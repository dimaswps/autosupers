/* AutoSupers panel for Premiere Pro (CEP). The engine (Whisper + Suppers
   rules) runs in the panel's Node.js context; ExtendScript (jsx/host.jsx)
   reads the sequence and places the supers. */
(function () {
  'use strict';

  var hasCep = typeof window.__adobe_cep__ !== 'undefined';
  var nodeRequire = typeof window.require === 'function' ? window.require
    : (window.cep_node && window.cep_node.require) || null;

  var ICON_DEL = '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';

  var state = { seq: null, tracks: {}, supers: [], busy: false };
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // --- Host bridges -------------------------------------------------------

  function extensionRoot() {
    if (!hasCep) return '';
    var p = decodeURI(window.__adobe_cep__.getSystemPath('extension'));
    return p.replace(/^file:\/\/\/(?=[A-Za-z]:)/, '').replace(/^file:\/\//, '');
  }
  function evalHost(script) {
    return new Promise(function (resolve) {
      if (!hasCep) { resolve('ERR:Panel tidak berjalan di Premiere.'); return; }
      window.__adobe_cep__.evalScript(script, function (res) { resolve(String(res)); });
    });
  }
  function hostJson(script) {
    return evalHost(script).then(function (res) {
      if (res.indexOf('OK:') !== 0) throw new Error(res.indexOf('ERR:') === 0 ? res.slice(4) : 'Premiere tidak merespons (' + res + ').');
      var body = res.slice(3);
      return body ? JSON.parse(body) : null;
    });
  }
  function jsStr(s) { return JSON.stringify(String(s)); }

  var engineCache = null;
  function loadEngine() {
    if (engineCache || !nodeRequire) return engineCache;
    var path = nodeRequire('path'), fs = nodeRequire('fs');
    var root = extensionRoot();
    var dirs = [path.join(root, 'core'), path.join(root, '..', 'core')];
    for (var i = 0; i < dirs.length; i++) {
      if (fs.existsSync(path.join(dirs[i], 'index.js'))) { engineCache = nodeRequire(dirs[i]); break; }
    }
    return engineCache;
  }
  function engineRoot() {
    var path = nodeRequire('path'), fs = nodeRequire('fs');
    var root = extensionRoot();
    return fs.existsSync(path.join(root, 'bin')) ? root : path.join(root, '..');
  }

  // --- Settings -----------------------------------------------------------

  var FIELDS = ['mode', 'mogrt', 'mogrtDirector', 'maxLines', 'fontSize', 'widthPct', 'censor', 'numbers',
    'pronouns', 'dropFinalPeriod', 'dictionary', 'showTech', 'useInOut'];
  function loadSettings() {
    try {
      var saved = JSON.parse(localStorage.getItem('autosupers.settings') || '{}');
      FIELDS.forEach(function (id) {
        if (!(id in saved)) return;
        var el = $(id);
        if (el.type === 'checkbox') el.checked = !!saved[id]; else el.value = saved[id];
      });
      if (saved.tracks) state.savedTracks = saved.tracks;
      if (saved.theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    } catch (e) { /* storage unavailable: defaults stay */ }
    syncMode();
  }
  function saveSettings() {
    var out = {};
    FIELDS.forEach(function (id) { var el = $(id); out[id] = el.type === 'checkbox' ? el.checked : el.value; });
    out.tracks = state.tracks;
    out.theme = document.documentElement.getAttribute('data-theme') || 'dark';
    try { localStorage.setItem('autosupers.settings', JSON.stringify(out)); } catch (e) { /* ignore */ }
  }
  function syncMode() { $('mogrtFields').hidden = $('mode').value !== 'mogrt'; }

  function parseDictionary(text) {
    return text.split(/\r?\n/).map(function (line) {
      var m = line.split(/\s*(?:=>|=|→)\s*/);
      return m.length >= 2 && m[0].trim() ? { from: m[0].trim(), to: m.slice(1).join(' ').trim() } : null;
    }).filter(Boolean);
  }

  function engineSettings() {
    var seq = state.seq || {};
    return {
      maxLines: Number($('maxLines').value) || 2,
      fontSize: Number($('fontSize').value) || 70,
      widthPct: Number($('widthPct').value) || 82,
      frameWidth: seq.width || 1080,
      censor: $('censor').checked,
      numbers: $('numbers').checked,
      pronouns: $('pronouns').checked,
      dropFinalPeriod: $('dropFinalPeriod').checked,
      dictionary: parseDictionary($('dictionary').value),
    };
  }

  // --- Messages -----------------------------------------------------------

  function showError(msg) { var e = $('error'); e.textContent = msg; e.hidden = !msg; }
  var toastTimer = null;
  function toast(msg, kind) {
    var t = $('toast');
    t.textContent = msg; t.className = 'toast' + (kind ? ' ' + kind : ''); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }
  function progress(label, f) {
    $('progress').hidden = false;
    $('status').textContent = label + (f != null && f > 0 && f < 1 ? ' · ' + Math.round(f * 100) + '%' : '');
    $('barFill').style.width = Math.round((f || 0) * 100) + '%';
  }
  function progressDone() { $('progress').hidden = true; $('barFill').style.width = '0'; }

  // --- Tabs ---------------------------------------------------------------

  function showTab(name) {
    var start = name === 'start';
    $('tabStart').setAttribute('aria-selected', String(start));
    $('tabReview').setAttribute('aria-selected', String(!start));
    $('panelStart').hidden = !start;
    $('panelReview').hidden = start;
    updateRunButton();
  }
  function updateRunButton() {
    var review = $('panelStart').hidden;
    $('runLabel').textContent = review ? 'Masukkan ke timeline' : (state.supers.length ? 'Buat ulang supers' : 'Buat supers');
    $('run').disabled = state.busy || (!review && !state.seq) || (review && !state.supers.length);
  }

  // --- Sequence -----------------------------------------------------------

  function setupCheck() {
    if (!nodeRequire) return 'Panel tidak bisa menjalankan Node.js. Pasang ulang AutoSupers.';
    var engine = loadEngine();
    if (!engine) return 'Engine AutoSupers tidak ditemukan. Pasang ulang AutoSupers.';
    var miss = engine.tools.missing(engine.tools.locate(engineRoot()));
    return miss.length ? 'Belum terpasang: ' + miss.join(', ') + '. Jalankan installer AutoSupers lagi.' : '';
  }

  function refreshSeq() {
    if (!hasCep) return Promise.resolve();
    return hostJson('autosupers_seqInfo()').then(function (seq) {
      var changed = !state.seq || state.seq.id !== seq.id;
      state.seq = seq;
      $('seqName').textContent = seq.name + ' · ' + seq.width + '×' + seq.height;
      $('refreshSeq').classList.add('filled');
      if (changed) {
        state.tracks = {};
        var saved = state.savedTracks || {};
        seq.audioTracks.forEach(function (t) {
          var key = 'A' + (t.index + 1);
          state.tracks[key] = key in saved ? saved[key] : (!t.muted && t.clips > 0);
        });
      }
      renderTracks();
    }).catch(function (e) {
      state.seq = null;
      $('seqName').textContent = e.message;
      $('refreshSeq').classList.remove('filled');
      $('trackCard').hidden = true;
    }).then(updateRunButton);
  }

  function renderTracks() {
    var seq = state.seq;
    $('trackCard').hidden = !seq || !seq.audioTracks.length;
    if (!seq) return;
    $('tracks').innerHTML = seq.audioTracks.map(function (t) {
      var key = 'A' + (t.index + 1), on = !!state.tracks[key];
      var label = esc(key) + (t.name && t.name !== 'Audio ' + (t.index + 1) ? ' <span class="n">' + esc(t.name) + '</span>' : '');
      return '<label class="track-pill' + (on ? ' on' : '') + '"><input type="checkbox" data-track="' + key + '"' + (on ? ' checked' : '') + '>' + label + '</label>';
    }).join('');
    var hasInOut = seq.outPoint > seq.inPoint && (seq.inPoint > 0 || seq.outPoint < seq.end - 0.01);
    $('useInOut').parentNode.hidden = !hasInOut;
  }

  // --- Generate -----------------------------------------------------------

  function generate() {
    showError('');
    var problem = setupCheck();
    if (problem) { showError(problem); return; }
    var picked = state.seq.audioTracks.filter(function (t) { return state.tracks['A' + (t.index + 1)]; })
      .map(function (t) { return t.index; });
    if (!picked.length) { showError('Pilih minimal satu track audio yang berisi dialog.'); return; }
    saveSettings();
    state.busy = true; updateRunButton();
    progress('Membaca timeline', 0);
    var engine = loadEngine();
    hostJson('autosupers_audioClips(' + jsStr(picked.join(',')) + ')').then(function (res) {
      if (!res.clips.length) throw new Error('Track yang dipilih tidak berisi klip audio.');
      var ctx = { root: engineRoot(), onStep: progress, projectPath: res.projectPath };
      var seq = state.seq;
      if ($('useInOut').checked && seq.outPoint > seq.inPoint) { ctx.rangeStart = seq.inPoint; ctx.rangeEnd = seq.outPoint; }
      state.skippedSpeed = res.skippedSpeed;
      return engine.run(res.clips, engineSettings(), ctx);
    }).then(function (out) {
      state.supers = out.supers;
      state.audioSec = out.duration;
      state.missing = out.missing || [];
      if (!state.supers.length) throw new Error('Tidak ada dialog yang terdengar di track yang dipilih.');
      renderReview();
      $('tabReview').disabled = false;
      showTab('review');
    }).catch(function (e) {
      showError(e.message);
    }).then(function () {
      state.busy = false; progressDone(); updateRunButton();
    });
  }

  // --- Review -------------------------------------------------------------

  function fmtTime(sec) {
    var fps = (state.seq && state.seq.fps) || 30;
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60), f = Math.floor((sec % 1) * fps);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + (($('showTech').checked) ? ':' + (f < 10 ? '0' : '') + f : '');
  }

  function noteFor(sp) {
    var notes = [];
    if (sp.overflow) notes.push('<span class="sp-note">Terlalu panjang untuk ' + ($('maxLines').value === '1' ? '1 baris' : '2 baris') + '. Pecah jadi dua supers atau persingkat.</span>');
    (sp.flags || []).forEach(function (f) {
      if (f.kind === 'censor') notes.push('<span class="sp-note info">Disensor dari "' + esc(f.original) + '". Pilihan lain: ' + esc(f.options.slice(1).join(', ')) + '</span>');
    });
    if ($('showTech').checked) notes.push('<span class="sp-note info">' + sp.start.toFixed(2) + '–' + sp.end.toFixed(2) + ' detik</span>');
    return notes.join('');
  }

  function renderReview() {
    var list = state.supers;
    var dir = list.filter(function (s) { return s.director; }).length;
    var summary = list.length + ' supers' + (dir ? ', ' + dir + ' Director' : '') + '. Cek typo dan nama, tandai baris Director, lalu masukkan ke timeline. Shift+Enter untuk pindah baris.';
    if (state.skippedSpeed) summary += ' ' + state.skippedSpeed + ' klip dengan speed bukan 100% dilewati.';
    if (state.missing && state.missing.length) {
      summary += ' ' + state.missing.length + ' file audio tidak ditemukan di komputer ini dan dilewati (' +
        state.missing.slice(0, 2).map(function (p) { return p.split(/[\\/]/).pop(); }).join(', ') + (state.missing.length > 2 ? ', …' : '') +
        '). Relink di Premiere kalau dialognya ada di file itu.';
    }
    $('reviewSummary').textContent = summary;
    $('reviewCount').textContent = list.length;
    $('reviewCount').hidden = !list.length;
    $('supersList').innerHTML = list.map(function (sp, i) {
      return '<li class="sp' + (sp.director ? ' director' : '') + (sp.overflow ? ' overflow' : '') + '" data-i="' + i + '">' +
        '<button class="sp-who" type="button" data-act="who" aria-label="' + (sp.director ? 'Director (kuning). Klik untuk ganti ke talent' : 'Talent (putih). Klik untuk ganti ke Director') + '" title="Talent / Director"></button>' +
        '<div class="sp-body">' +
          '<button class="sp-time" type="button" data-act="seek" title="Lompat ke sini di timeline">' + fmtTime(sp.start) + '</button>' +
          '<div class="sp-text" contenteditable="true" spellcheck="false" data-act="text">' + esc(sp.lines.join('\n')) + '</div>' +
          noteFor(sp) +
          (sp.dirty ? '<button class="sp-push" type="button" data-act="push" title="Ganti teks klip ini saja di timeline">Perbarui di timeline</button>' : '') +
        '</div>' +
        '<button class="sp-del" type="button" data-act="del" aria-label="Hapus supers ini" title="Hapus">' + ICON_DEL + '</button>' +
      '</li>';
    }).join('');
  }

  function onListClick(ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    var li = btn.closest('.sp'), i = Number(li.getAttribute('data-i')), sp = state.supers[i];
    var act = btn.getAttribute('data-act');
    if (act === 'who') { sp.director = !sp.director; renderReview(); focusRow(i, '.sp-who'); }
    else if (act === 'del') { state.supers.splice(i, 1); renderReview(); updateRunButton(); }
    else if (act === 'seek') { evalHost('autosupers_seek(' + sp.start + ')'); }
    else if (act === 'push') { updateOnTimeline(sp, btn); }
  }
  function focusRow(i, sel) {
    var el = document.querySelector('.sp[data-i="' + i + '"] ' + sel);
    if (el) el.focus();
  }

  // Edited text is re-laid with the same line rules.
  function onTextCommit(ev) {
    var el = ev.target;
    if (!el.classList || !el.classList.contains('sp-text')) return;
    var i = Number(el.closest('.sp').getAttribute('data-i')), sp = state.supers[i];
    // Shift+Enter breaks (\n) are kept; otherwise the lines are re-laid automatically.
    var raw = el.innerText.replace(/\r/g, '').split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); })
      .filter(Boolean).join('\n').toLocaleUpperCase('id-ID');
    if (!raw) { state.supers.splice(i, 1); renderReview(); return; }
    layOut(sp, raw);
    renderReview();
  }
  function layOut(sp, text) {
    var lay = loadEngine().relayout(text, engineSettings());
    sp.lines = lay.lines; sp.text = lay.lines.join('\n'); sp.overflow = !lay.fits; sp.manual = !!lay.manual;
    if (sp.placed != null) sp.dirty = sp.text !== sp.placed;
  }

  // Push one edited supers to its clip on the timeline (MOGRT mode).
  function updateOnTimeline(sp, btn) {
    var fs = nodeRequire('fs'), path = nodeRequire('path'), os = nodeRequire('os');
    var file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'autosupers-')), 'update.json');
    fs.writeFileSync(file, JSON.stringify({ start: sp.start, oldText: sp.placed, text: sp.text }));
    if (btn) btn.disabled = true;
    showError('');
    hostJson('autosupers_updateMogrt(' + jsStr(file) + ')').then(function () {
      sp.placed = sp.text; sp.dirty = false;
      toast('Supers ' + fmtTime(sp.start) + ' diperbarui di timeline', 'ok');
    }).catch(function (e) { showError(e.message); }).then(renderReview);
  }
  // Font size / line width / max lines changed: re-lay the supers in Review.
  function relayoutAll() {
    if (!state.supers.length || !loadEngine()) return;
    state.supers.forEach(function (sp) { layOut(sp, sp.lines.join(sp.manual ? '\n' : ' ')); });
    renderReview();
  }
  function onTextKey(ev) {
    if (!(ev.target.classList && ev.target.classList.contains('sp-text')) || ev.key !== 'Enter') return;
    ev.preventDefault();
    if (ev.shiftKey) document.execCommand('insertLineBreak');
    else ev.target.blur();
  }

  // --- Insert -------------------------------------------------------------

  function insert() {
    showError('');
    var mode = $('mode').value;
    if (mode === 'mogrt' && !$('mogrt').value) {
      showError('Pilih template MOGRT supers dulu di Pengaturan, atau ganti mode ke Caption track.');
      openSettings(true);
      return;
    }
    var fs = nodeRequire('fs'), path = nodeRequire('path'), os = nodeRequire('os');
    var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autosupers-'));
    state.busy = true; updateRunButton();
    progress('Memasukkan supers ke timeline', 0.5);
    var job;
    if (mode === 'mogrt') {
      var plan = {
        mogrt: $('mogrt').value, mogrtDirector: $('mogrtDirector').value,
        supers: state.supers.map(function (s) { return { start: s.start, end: s.end, text: s.lines.join('\n'), director: !!s.director }; }),
      };
      var file = path.join(dir, 'plan.json');
      fs.writeFileSync(file, JSON.stringify(plan));
      job = hostJson('autosupers_insertMogrt(' + jsStr(file) + ')').then(function (r) {
        var msg = r.inserted + ' supers masuk ke V' + r.track;
        // Remember what went in, so a later edit can update just that clip.
        if (r.inserted) {
          state.supers.forEach(function (s) { s.placed = s.lines.join('\n'); s.dirty = false; });
          renderReview();
        }
        if (r.textFail) showError(r.textFail + ' dari ' + r.inserted + ' supers teksnya tidak berganti. ' + (r.diag || '') +
          ' Kirim pesan ini ke Head Video Editor kalau masih terjadi.');
        toast(msg, 'ok');
      });
    } else {
      var engine = loadEngine(), srt = [];
      var talent = state.supers.filter(function (s) { return !s.director; });
      var director = state.supers.filter(function (s) { return s.director; });
      var name = (state.seq && state.seq.name ? state.seq.name : 'Sequence').replace(/[\\/:*?"<>|]/g, '-');
      if (talent.length) { var a = path.join(dir, name + ' - Supers Talent.srt'); fs.writeFileSync(a, engine.toSrt(talent)); srt.push(a); }
      if (director.length) { var b = path.join(dir, name + ' - Supers Director.srt'); fs.writeFileSync(b, engine.toSrt(director)); srt.push(b); }
      var pf = path.join(dir, 'plan.json');
      fs.writeFileSync(pf, JSON.stringify({ srt: srt }));
      job = hostJson('autosupers_insertCaptions(' + jsStr(pf) + ')').then(function (r) {
        toast(r.tracks.length + ' caption track dibuat. Terapkan style supers di Essential Graphics.', 'ok');
      });
    }
    job.catch(function (e) { showError(e.message); }).then(function () {
      state.busy = false; progressDone(); updateRunButton(); refreshSeq();
    });
  }

  // --- Update from GitHub -----------------------------------------------------

  var pendingUpdate = null, updating = false;

  function showVersion() {
    var engine = loadEngine();
    var v = engine && hasCep ? engine.readInstalledVersion(extensionRoot()) : null;
    if (v) { $('appVersion').textContent = v; $('settingsVersion').textContent = v; }
  }
  function updateStatus(msg, bad) {
    var el = $('updateStatus');
    el.textContent = msg; el.className = 'update-status' + (bad ? ' bad' : ''); el.hidden = false;
  }
  function showUpdate(latest) {
    pendingUpdate = latest;
    $('updateTitle').textContent = 'Versi ' + latest.version + ' tersedia';
    $('updateNotes').innerHTML = (latest.notes || []).slice(0, 5).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');
    $('updateStatus').hidden = true;
    $('updateActions').hidden = false;
    $('updateNow').disabled = false; $('updateLater').disabled = false;
    $('updateBanner').hidden = false;
  }
  // silent: the check when the panel opens. A newer version only lights a
  // dot on the Update button; it never interrupts.
  function checkUpdates(silent) {
    var engine = loadEngine();
    if (!engine || !hasCep) { if (!silent) toast('Cek update hanya bisa dari dalam Premiere.', 'bad'); return; }
    var btn = $('updateBtn');
    if (!silent) btn.classList.add('checking');
    engine.checkForUpdate(extensionRoot()).then(function (res) {
      btn.classList.remove('checking');
      if (res.available) {
        pendingUpdate = res.latest;
        $('updateDot').hidden = false;
        btn.title = 'Versi ' + res.latest.version + ' tersedia';
        if (!silent) showUpdate(res.latest);
      } else if (!silent) {
        toast('Sudah versi terbaru (v' + res.current + ')', 'ok');
      }
    }).catch(function () {
      btn.classList.remove('checking');
      if (!silent) toast('Gagal cek update. Cek koneksi internet.', 'bad');
    });
  }
  function installUpdate() {
    if (!pendingUpdate || updating) return;
    if (state.busy) { updateStatus('Tunggu proses supers selesai dulu, lalu klik Update lagi.', true); return; }
    var engine = loadEngine();
    updating = true;
    $('updateNow').disabled = true; $('updateLater').disabled = true;
    engine.applyUpdate(extensionRoot(), pendingUpdate, function (msg) { updateStatus(msg); })
      .then(function (res) {
        $('updateActions').hidden = true;
        if (res.restartNeeded) {
          updateStatus('Versi ' + res.version + ' terpasang. Tutup lalu buka lagi Premiere untuk menyelesaikan update.');
          return;
        }
        updateStatus('Versi ' + res.version + ' terpasang. Memuat ulang panel…');
        var root = extensionRoot();
        Object.keys(nodeRequire.cache || {}).forEach(function (k) { if (k.indexOf(root) === 0) delete nodeRequire.cache[k]; });
        setTimeout(function () { window.location.reload(); }, 900);
      })
      .catch(function (e) {
        updateStatus(e.message, true);
        updating = false;
        $('updateNow').disabled = false; $('updateLater').disabled = false;
      });
  }

  // --- Wiring -------------------------------------------------------------

  function openSettings(open) {
    $('settings').hidden = !open;
    $('toggleSettings').setAttribute('aria-expanded', String(open));
  }

  function pickFile(id) {
    if (!window.cep || !window.cep.fs) { toast('Dialog file hanya tersedia di Premiere.', 'bad'); return; }
    var res = window.cep.fs.showOpenDialogEx(false, false, 'Pilih template supers (.mogrt)', '', ['mogrt']);
    if (res && res.data && res.data.length) { $(id).value = res.data[0]; saveSettings(); }
  }

  function init() {
    loadSettings();
    $('toggleSettings').addEventListener('click', function () { openSettings($('settings').hidden); });
    $('toggleTheme').addEventListener('click', function () {
      var root = document.documentElement;
      if (root.getAttribute('data-theme') === 'light') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', 'light');
      saveSettings();
    });
    FIELDS.forEach(function (id) { $(id).addEventListener('change', function () { syncMode(); saveSettings(); }); });
    ['fontSize', 'widthPct', 'maxLines'].forEach(function (id) { $(id).addEventListener('change', relayoutAll); });
    $('showTech').addEventListener('change', function () { if (state.supers.length) renderReview(); });
    document.querySelectorAll('[data-pick]').forEach(function (b) {
      b.addEventListener('click', function () { pickFile(b.getAttribute('data-pick')); });
    });
    $('tabStart').addEventListener('click', function () { showTab('start'); });
    $('tabReview').addEventListener('click', function () { showTab('review'); });
    $('refreshSeq').addEventListener('click', refreshSeq);
    $('tracks').addEventListener('change', function (ev) {
      var key = ev.target.getAttribute('data-track');
      if (!key) return;
      state.tracks[key] = ev.target.checked;
      saveSettings(); renderTracks();
    });
    $('supersList').addEventListener('click', onListClick);
    $('supersList').addEventListener('focusout', onTextCommit);
    $('supersList').addEventListener('keydown', onTextKey);
    $('run').addEventListener('click', function () {
      if (state.busy) return;
      if ($('panelStart').hidden) insert(); else generate();
    });
    window.addEventListener('focus', function () { if (!state.busy) refreshSeq(); });
    $('updateNow').addEventListener('click', installUpdate);
    $('updateLater').addEventListener('click', function () { $('updateBanner').hidden = true; });
    $('updateBtn').addEventListener('click', function () {
      if (updating || this.classList.contains('checking')) return;
      if (pendingUpdate && $('updateBanner').hidden) showUpdate(pendingUpdate); else checkUpdates(false);
    });
    showVersion();
    if (hasCep) setTimeout(function () { checkUpdates(true); }, 1500);

    if (hasCep) {
      var problem = setupCheck();
      $('setupCard').hidden = !problem;
      $('setupText').textContent = problem;
      // Premiere keeps the host.jsx it loaded at startup, also after an
      // in-panel update reloads this page: load the installed one again.
      evalHost('$.evalFile(new File(' + jsStr(extensionRoot() + '/jsx/host.jsx') + '));"ok"').then(refreshSeq);
    } else {
      demo();
    }
    updateRunButton();
  }

  // Outside Premiere (browser preview): sample data so the layout can be checked.
  function demo() {
    state.seq = { name: 'IG - Tanya Kantor EP12', width: 1080, height: 1920, fps: 30, end: 98, inPoint: 0, outPoint: 0,
      audioTracks: [{ index: 0, name: 'Audio 1', muted: false, clips: 4 }, { index: 1, name: 'Lav', muted: false, clips: 2 }, { index: 2, name: 'Musik', muted: false, clips: 1 }] };
    state.tracks = { A1: true, A2: true, A3: false };
    $('seqName').textContent = state.seq.name + ' · 1080×1920';
    $('refreshSeq').classList.add('filled');
    renderTracks();
    state.supers = [
      { start: 0.18, end: 1.63, lines: ['KAMU ASLI MANA?'], director: true, flags: [] },
      { start: 1.63, end: 3.9, lines: ['GUE DARI BEKASI,', 'TAPI KERJA DI JAKSEL'], director: false, flags: [] },
      { start: 3.9, end: 5.2, lines: ['LO NAIK KERETA', 'DI STASIUN MANA?'], director: true, flags: [] },
      { start: 5.2, end: 7.1, lines: ['KUCING, PAGI-PAGI', 'UDAH DESAK-DESAKAN'], director: false, flags: [{ kind: 'censor', original: 'anjing', options: ['KUCING', 'KAMBING', 'GUGUK'] }] },
      { start: 7.1, end: 9.4, lines: ['TIAP HARI 1.250 ORANG NUNGGU KERETA YANG SAMA DI PERON DUA'], director: false, flags: [], overflow: true },
    ];
    renderReview();
    $('tabReview').disabled = false;
  }

  document.addEventListener('DOMContentLoaded', init);
})();
