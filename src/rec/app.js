// ---------------------------------------------------------------- AKOR ÖNERİ: arayüz
(function () {
const C = window.Core, { model: Model, rhythm: Rh } = window.Rec;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'akoroneri.v1';
const TONICS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const BARS = [2, 4, 6, 8, 12, 16, 24, 32];
const MAX_SLOTS = 48;

// ---------------------------------------------------------------- DURUM + KALICILIK
const S = {
  tab: 'suggest',
  lib: { songs: [], dislikes: [], picks: [] },
  set: { tonic: 0, mode: 'major', adv: 0.4, loop: true, click: false, snap: 1, zoom: 170 },
  prog: Rh.newProg({ meter: '4/4', bpm: 100, bars: 8, patternId: 'perBar' }),
  sel: null, selHit: null, drag: null, cands: [], seed: 1, model: null, undo: [], redo: [], play: null, draft: null,
};
let store = null;
try { store = window.localStorage; store.getItem(KEY); } catch (e) { store = null; }
function persist() {
  if (!store) return;
  try { store.setItem(KEY, JSON.stringify({ v: 1, lib: S.lib, set: S.set, prog: S.prog, seed: S.seed })); } catch (e) { /* kota dolu / kapalı */ }
}
function restore() {
  if (!store) return;
  let d; try { d = JSON.parse(store.getItem(KEY)); } catch (e) { return; }
  if (!d || d.v !== 1) return;
  if (d.lib && Array.isArray(d.lib.songs)) S.lib = { songs: d.lib.songs.filter((s) => s && Array.isArray(s.seq)), dislikes: Array.isArray(d.lib.dislikes) ? d.lib.dislikes : [], picks: Array.isArray(d.lib.picks) ? d.lib.picks : [] };
  if (d.set) Object.assign(S.set, d.set);
  const p = d.prog;
  if (p && Rh.METERS[p.meter] && Array.isArray(p.hits) && p.hits.length && Array.isArray(p.chords)) {
    const ok = p.hits.every((h) => Number.isFinite(h.t) && Number.isFinite(h.d) && Number.isInteger(h.span));
    if (ok) { S.prog = Rh.adopt(p); S.prog.locks = p.chords.map((_, i) => !!(p.locks && p.locks[i])); }
  }
  if (Number.isFinite(d.seed)) S.seed = d.seed;
}

// ---------------------------------------------------------------- YARDIMCILAR
const flats = () => C.keyUsesFlats(S.set.tonic, S.set.mode);
// akor adı derece harfine göre yazılır: C majörde bVII = Bb (A# değil), IV = F; tonun kendi yazımı (Eb, F#…) korunur
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], LETTER_PC = [0, 2, 4, 5, 7, 9, 11], DEG_STEP = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
function spell(tok, tonic, fl) {
  const tn = C.pcName(tonic, fl), li = LETTERS.indexOf(tn[0]), pc = (tonic + tok.rel) % 12;
  if (li >= 0) {
    const L = (li + DEG_STEP[tok.rel]) % 7, acc = ((((pc - LETTER_PC[L]) % 12) + 18) % 12) - 6;
    if (Math.abs(acc) <= 1) return LETTERS[L] + (acc === 1 ? '#' : acc === -1 ? 'b' : '') + tok.q;
  }
  return C.pcName(pc, fl) + tok.q;
}
const nameOf = (key) => (key ? spell(Model.keyTok(key), S.set.tonic, flats()) : '?');
const romanOf = (key) => (key ? Model.roman(Model.keyTok(key)) : '');
const filled = (prog = S.prog) => prog.chords.every(Boolean);
function say(msg, err) { const el = $('#status'); el.textContent = msg; el.classList.toggle('err', !!err); }
function historyAt(i, prog = S.prog) { return prog.chords.slice(0, i).filter(Boolean); }
function targetSpan() {
  const n = S.prog.chords.length;
  if (S.sel != null && S.sel < n) return S.sel;
  const e = S.prog.chords.findIndex((k) => !k);
  return e < 0 ? null : e;
}
const clone = (o) => JSON.parse(JSON.stringify(o));
function snapshot() { S.undo.push(JSON.stringify({ prog: S.prog, sel: S.sel })); if (S.undo.length > 120) S.undo.shift(); S.redo = []; }
function restoreSnap(str) { const d = JSON.parse(str); S.prog = Rh.adopt(d.prog); S.sel = d.sel; S.selHit = null; }
function undo() { if (!S.undo.length) return; S.redo.push(JSON.stringify({ prog: S.prog, sel: S.sel })); restoreSnap(S.undo.pop()); afterChange(); }
function redo() { if (!S.redo.length) return; S.undo.push(JSON.stringify({ prog: S.prog, sel: S.sel })); restoreSnap(S.redo.pop()); afterChange(); }
function mutate(fn) { snapshot(); fn(); afterChange(); }
function afterChange() {
  S.sel = S.sel != null && S.sel < S.prog.chords.length ? S.sel : null;
  syncControls(); renderTL(); renderRomans(); renderNext(); renderCands(); persist();
  $('#btnUndo').disabled = !S.undo.length; $('#btnRedo').disabled = !S.redo.length;
}
function rebuildModel() {
  S.model = Model.buildModel(S.lib);
  $('#libCount').textContent = String(S.lib.songs.length);
}
const barsOfSpan = (prog, i) => (Rh.spanEnd(prog, i) - Rh.spanStart(prog, i)) / Rh.meterInfo(prog.meter).barU;

// ---------------------------------------------------------------- SES
let ctx = null;
const ensureCtx = () => { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
function voicings(keys, tonic) {
  const out = []; let prev = null;
  for (const k of keys) {
    if (!k) { out.push(null); continue; }
    const t = Model.keyTok(k), root = (t.rel + tonic) % 12, pcs = [...new Set(Model.chordPcs({ rel: root, q: t.q }))];
    let best = null;
    for (let r = 0; r < pcs.length; r++) {
      const order = pcs.slice(r).concat(pcs.slice(0, r));
      for (const low of [48, 60]) {
        let v = [low + (((order[0] - low) % 12) + 12) % 12];
        for (let j = 1; j < order.length; j++) { let m = v[j - 1] + 1; while (m % 12 !== order[j]) m++; v.push(m); }
        if (v[v.length - 1] - v[0] > 19 || v[0] < 48 || v[v.length - 1] > 79) continue;
        const centroid = v.reduce((a, b) => a + b, 0) / v.length;
        let cost = 0.3 * Math.abs(centroid - 63);
        if (prev) cost += v.reduce((a, m, i) => a + Math.abs(m - prev[Math.min(i, prev.length - 1)]), 0) / v.length;
        if (!best || cost < best.cost) best = { cost, v };
      }
    }
    prev = best ? best.v : prev;
    out.push({ upper: best ? best.v : [], bass: 36 + root });
  }
  return out;
}
function progEvents(prog) {
  const vs = voicings(prog.chords, S.set.tonic), spu = Rh.secPerU(prog), ev = [];
  const first = new Set();
  prog.hits.forEach((h) => { const v = vs[h.span]; if (!v) return; const re = first.has(h.span); first.add(h.span); const dur = Math.max(0.06, h.d * spu * 0.97); ev.push({ t: h.t * spu, dur, midi: v.bass, vel: re ? 62 : 84 }); for (const m of v.upper) ev.push({ t: h.t * spu, dur, midi: m, vel: re ? 58 : 76 }); });
  return ev;
}
function renderAudio(prog, { loop = false, click = false } = {}) {
  const sr = 44100, spu = Rh.secPerU(prog), total = Rh.totalU(prog) * spu, tail = 1.6;
  const len = Math.round((total + tail) * sr), buf = C.renderSynth(progEvents(prog), sr, len, 1);
  if (click) {
    const m = Rh.meterInfo(prog.meter);
    for (let b = 0; b < prog.bars; b++) m.starts.forEach((s, i) => {
      const t0 = Math.round((b * m.barU + s) * spu * sr), f = i === 0 ? 1900 : 1250;
      for (let k = 0; k < 1400 && t0 + k < len; k++) buf[t0 + k] += 0.22 * Math.sin((2 * Math.PI * f * k) / sr) * Math.exp(-k / 260);
    });
  }
  const n = Math.round(total * sr);
  let out = buf;
  if (loop) { out = new Float32Array(n); for (let i = 0; i < len; i++) out[i % n] += buf[i]; } // kuyruk başa katlanır: döngü kesintisiz
  let pk = 0; for (let i = 0; i < out.length; i++) pk = Math.max(pk, Math.abs(out[i]));
  if (pk > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / pk;
  return { data: out, sr, secs: total };
}
function stopPlay() {
  if (S.play) { try { S.play.src.onended = null; S.play.src.stop(); } catch (e) { /* bitmiş */ } cancelAnimationFrame(S.play.raf); S.play = null; }
  const ph = $('.ph'); if (ph) ph.style.display = 'none';
  $('#btnPlay').textContent = '▶ Çal';
}
function playProg(prog, { main = false, loop = false } = {}) {
  stopPlay();
  const ac = ensureCtx(), r = renderAudio(prog, { loop, click: main && S.set.click });
  const ab = ac.createBuffer(1, r.data.length, r.sr); ab.copyToChannel(r.data, 0);
  const src = ac.createBufferSource(); src.buffer = ab; src.loop = loop; src.connect(ac.destination);
  const p = { src, t0: ac.currentTime + 0.05, secs: r.secs, main, raf: 0 };
  src.onended = () => { if (S.play === p) stopPlay(); };
  src.start(p.t0); S.play = p;
  if (main) {
    $('#btnPlay').textContent = '❚❚ Durdur';
    const px = S.set.zoom / 32, tick = () => {
      if (S.play !== p) return;
      const e = Math.max(0, ac.currentTime - p.t0), u = (loop ? e % p.secs : Math.min(e, p.secs)) / Rh.secPerU(prog);
      const ph = $('#tl .ph'); if (ph) { ph.style.display = 'block'; ph.style.left = u * px + 'px'; }
      p.raf = requestAnimationFrame(tick);
    };
    tick();
  }
}
const togglePlay = () => { if (S.play && S.play.main) stopPlay(); else playProg(S.prog, { main: true, loop: S.set.loop }); };

// önizleme: önceki akor + aday akor, 1 ölçü her biri
function previewKeys(keys) {
  const pr = Rh.newProg({ meter: S.prog.meter, bpm: S.prog.bpm, bars: keys.length, patternId: 'perBar' });
  pr.chords = keys.slice();
  playProg(pr, { main: false, loop: false });
}

// ---------------------------------------------------------------- KONTROLLER
function fillSelect(el, items, val) { el.innerHTML = items.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''); el.value = String(val); }
function initControls() {
  fillSelect($('#inTonic'), TONICS.map((t, i) => [i, t]), S.set.tonic);
  fillSelect($('#inMeter'), Rh.METER_IDS.map((m) => [m, m]), S.prog.meter);
  fillSelect($('#inBars'), BARS.map((b) => [b, b + ' ölçü']), S.prog.bars);
  fillSelect($('#inPattern'), Rh.PATTERNS.map((p) => [p.id, p.name]), S.prog.patternId);
  const keys = [['auto', 'Otomatik'], ...TONICS.flatMap((t, i) => [[`${i}:major`, t + ' majör'], [`${i}:minor`, t + ' minör']])];
  fillSelect($('#libKey'), keys, 'auto');
  fillSelect($('#libMeter'), Object.keys(C.METERS).map((m) => [m, m]), '4/4');
}
function syncControls() {
  $('#inTonic').value = String(S.set.tonic); $('#inMode').value = S.set.mode; $('#inMeter').value = S.prog.meter; $('#inBpm').value = String(S.prog.bpm);
  if (![...$('#inBars').options].some((o) => +o.value === S.prog.bars)) $('#inBars').insertAdjacentHTML('beforeend', `<option value="${S.prog.bars}">${S.prog.bars} ölçü</option>`);
  $('#inBars').value = String(S.prog.bars); $('#inPattern').value = S.prog.patternId; $('#inChange').value = S.prog.change;
  $('#inAdv').value = String(Math.round(S.set.adv * 100)); $('#advOut').textContent = String(Math.round(S.set.adv * 100));
  $('#chkLoop').checked = S.set.loop; $('#chkClick').checked = S.set.click; $('#inSnap').value = String(S.set.snap); $('#inZoom').value = String(S.set.zoom);
  const p = Rh.patternById(S.prog.patternId), n = S.prog.chords.length;
  $('#patternHint').innerHTML = `${esc(p.tr)} · <b>${n}</b> akor yuvası, <b>${S.prog.hits.length}</b> vuruş${S.prog.edited ? ' · <em>elle düzenlendi</em> <button id="btnResetRhythm" class="linkbtn">ritmi sıfırla</button>' : ''}`;
  const rr = $('#btnResetRhythm'); if (rr) rr.onclick = () => mutate(() => { S.prog.edited = false; Rh.relayout(S.prog); });
}
function bindControls() {
  $('#inTonic').onchange = (e) => { S.set.tonic = +e.target.value; afterChange(); };
  $('#inMode').onchange = (e) => { S.set.mode = e.target.value; S.cands = []; afterChange(); };
  $('#inMeter').onchange = (e) => mutate(() => { S.prog.meter = e.target.value; S.prog.edited = false; Rh.relayout(S.prog); });
  $('#inBpm').onchange = (e) => { S.prog.bpm = Math.max(40, Math.min(240, +e.target.value || 100)); afterChange(); if (S.play && S.play.main) playProg(S.prog, { main: true, loop: S.set.loop }); };
  $('#inBars').onchange = (e) => mutate(() => { S.prog.bars = +e.target.value; S.prog.edited = false; Rh.relayout(S.prog); S.cands = []; });
  $('#inPattern').onchange = (e) => mutate(() => { S.prog.patternId = e.target.value; S.prog.change = Rh.patternById(S.prog.patternId).change; S.prog.edited = false; Rh.relayout(S.prog); S.cands = []; });
  $('#inChange').onchange = (e) => mutate(() => { S.prog.change = e.target.value; S.prog.edited = false; Rh.relayout(S.prog); S.cands = []; });
  $('#inAdv').oninput = (e) => { S.set.adv = +e.target.value / 100; $('#advOut').textContent = e.target.value; persist(); };
  $('#chkLoop').onchange = (e) => { S.set.loop = e.target.checked; persist(); if (S.play && S.play.main) playProg(S.prog, { main: true, loop: S.set.loop }); };
  $('#chkClick').onchange = (e) => { S.set.click = e.target.checked; persist(); if (S.play && S.play.main) playProg(S.prog, { main: true, loop: S.set.loop }); };
  $('#inSnap').onchange = (e) => { S.set.snap = +e.target.value; persist(); renderTL(); };
  $('#inZoom').onchange = (e) => { S.set.zoom = +e.target.value; persist(); renderTL(); };
  $('#btnPlay').onclick = togglePlay;
  $('#btnStop').onclick = stopPlay;
  $('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
  $('#btnClear').onclick = () => mutate(() => { S.prog.chords = S.prog.chords.map(() => null); S.prog.locks = S.prog.locks.map(() => false); S.sel = null; S.cands = []; });
  $('#btnPutText').onclick = putFromText;
  $('#inChordText').onkeydown = (e) => { if (e.key === 'Enter') putFromText(); };
  $('#btnGen').onclick = () => genCands(false);
  $('#btnMore').onclick = () => genCands(true);
  $('#btnSaveLib').onclick = saveProgToLibrary;
  $('#btnMidi').onclick = exportMidi; $('#btnText').onclick = exportText;
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
}
function setTab(t) {
  S.tab = t; stopPlay();
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $('#tabSuggest').hidden = t !== 'suggest'; $('#tabLibrary').hidden = t !== 'library';
  if (t === 'library') renderLibrary();
}

// ---------------------------------------------------------------- ZAMAN ÇİZELGESİ
function renderTL() {
  const tl = $('#tl'), P = S.prog, m = Rh.meterInfo(P.meter), px = S.set.zoom / 32, total = Rh.totalU(P), target = targetSpan();
  const snapPx = S.set.snap * px;
  tl.style.width = Math.ceil(total * px) + 'px';
  tl.style.backgroundImage = snapPx >= 3.5 ? `repeating-linear-gradient(90deg, rgba(168,156,130,.13) 0 1px, transparent 1px ${snapPx}px)` : 'none';
  let h = '<div class="ruler"></div>';
  for (let b = 0; b < P.bars; b++) {
    h += `<div class="gl m" style="left:${b * m.barU * px}px"></div><div class="rl" style="left:${b * m.barU * px}px">${b + 1}</div>`;
    m.starts.forEach((s, i) => { if (i) h += `<div class="gl b" style="left:${(b * m.barU + s) * px}px"></div>`; });
  }
  h += '<div class="lane">';
  const seen = new Set();
  P.hits.forEach((x, i) => {
    const re = seen.has(x.span); seen.add(x.span);
    const key = P.chords[x.span], cls = ['hit', re ? 're' : '', x.span === S.sel ? 'sel' : '', !key ? 'empty' : '', x.span === target && !re ? 'target' : ''].join(' ');
    const body = re ? '<div class="nm" aria-hidden="true">↺</div>' : `<div class="nm">${key ? esc(nameOf(key)) : '?'}</div><div class="rn">${key ? esc(romanOf(key)) : 'boş'}</div>${key ? `<span class="lk" data-lock="${x.span}" title="Kilit: Öner bu akoru değiştirmez">${P.locks[x.span] ? '🔒' : '🔓'}</span>` : ''}`;
    h += `<div class="${cls}" data-i="${i}" data-span="${x.span}" tabindex="0" role="button" aria-label="${key ? esc(nameOf(key)) : 'boş yuva'}, ${esc(Rh.posLabel(P, x.t))}" style="left:${x.t * px}px;width:${Math.max(12, x.d * px - 2)}px">${body}<span class="rh" data-rh="1"></span></div>`;
  });
  h += '</div><div class="ph"></div>';
  tl.innerHTML = h;
}
function markSel() { // yeniden çizmeden seçimi / hedef yuvayı işaretle (çift tıklama için öğeler yerinde kalmalı)
  const t = targetSpan(), seen = new Set();
  document.querySelectorAll('#tl .hit').forEach((el) => { const sp = +el.dataset.span, re = seen.has(sp); seen.add(sp); el.classList.toggle('sel', sp === S.sel); el.classList.toggle('target', sp === t && !re); });
}
function selectHit(i) { const hit = S.prog.hits[i]; S.selHit = hit ? hit.id : null; S.sel = hit ? hit.span : null; }
function bindTL() {
  const tl = $('#tl');
  const unitAt = (clientX) => { const r = tl.getBoundingClientRect(); return (clientX - r.left) / (S.set.zoom / 32); };
  const tip = (txt, x) => { let t = $('.tip', tl); if (!txt) { if (t) t.remove(); return; } if (!t) { t = document.createElement('div'); t.className = 'tip'; tl.appendChild(t); } t.textContent = txt; t.style.left = x + 'px'; };
  tl.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return; // sağ / orta tuş sürükleme başlatmaz (sağ tık = sil)
    const el = e.target.closest('.hit'); if (!el) return;
    if (e.target.dataset.lock != null) { mutate(() => { const i = +e.target.dataset.lock; S.prog.locks[i] = !S.prog.locks[i]; }); e.preventDefault(); return; }
    const i = +el.dataset.i, hit = S.prog.hits[i];
    selectHit(i);
    S.drag = { i, id: hit.id, kind: e.target.dataset.rh ? 'resize' : 'move', x0: e.clientX, t0: hit.t, d0: hit.d, started: false };
    try { tl.setPointerCapture(e.pointerId); } catch (err) { /* sentetik olay */ }
    markSel(); renderNext(); e.preventDefault();
  });
  tl.addEventListener('pointermove', (e) => {
    const d = S.drag; if (!d) return;
    const px = S.set.zoom / 32, dx = (e.clientX - d.x0) / px;
    if (!d.started) { if (Math.abs(dx) * px < 3) return; d.started = true; snapshot(); }
    const sn = S.set.snap, i = S.prog.hits.findIndex((x) => x.id === d.id); if (i < 0) return;
    const changed = d.kind === 'move' ? Rh.moveHit(S.prog, i, Math.round((d.t0 + dx) / sn) * sn) : Rh.resizeHit(S.prog, i, Math.round((d.d0 + dx) / sn) * sn);
    if (changed) { S.prog.edited = true; renderTL(); const h = S.prog.hits[i]; tip(d.kind === 'move' ? Rh.posLabel(S.prog, h.t) : `uzunluk ${h.d}/32`, h.t * px); }
  });
  const end = (e) => {
    const d = S.drag; if (!d) return; S.drag = null; tip(null);
    try { tl.releasePointerCapture(e.pointerId); } catch (err) { /* yok */ }
    if (d.started) afterChange(); else markSel();
  };
  tl.addEventListener('pointerup', end); tl.addEventListener('pointercancel', end);
  tl.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.hit') || (document.elementFromPoint(e.clientX, e.clientY) || e.target).closest('.hit'); if (!el) return; // işaretçi yakalama olayı #tl'ye yönlendirir
    const sn = S.set.snap, t = Math.round(unitAt(e.clientX) / sn) * sn;
    mutate(() => { if (!Rh.addHit(S.prog, t)) say('Buraya vuruş eklenemez (aynı konumda vuruş var).', true); else { S.prog.edited = true; S.cands = []; } });
  });
  tl.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.hit') || (document.elementFromPoint(e.clientX, e.clientY) || e.target).closest('.hit'); if (!el) return; e.preventDefault();
    const i = +el.dataset.i; mutate(() => { if (!Rh.removeHit(S.prog, i)) say('Bu vuruş silinemez (son vuruş ya da yuvanın tek vuruşu).', true); else { S.prog.edited = true; S.cands = []; } });
  });
  tl.addEventListener('keydown', (e) => {
    const el = e.target.closest('.hit'); if (!el) return;
    const i = +el.dataset.i;
    if (e.key === 'Enter' || e.key === ' ') { selectHit(i); markSel(); renderNext(); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { mutate(() => { if (Rh.removeHit(S.prog, i)) { S.prog.edited = true; S.cands = []; } }); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowLeft' ? -1 : 1, h = S.prog.hits[i]; snapshot(); if (Rh.moveHit(S.prog, i, h.t + dir * S.set.snap)) S.prog.edited = true; afterChange();
      const again = $(`.hit[data-i="${i}"]`); if (again) again.focus(); e.preventDefault();
    }
  });
}
function renderRomans() {
  const P = S.prog, parts = [];
  P.chords.forEach((k, i) => { if (k) parts.push(`<b>${esc(nameOf(k))}</b> <span>${esc(romanOf(k))}</span>`); else parts.push('<span>?</span>'); });
  $('#romans').innerHTML = parts.join(' – ') + (filled() ? '' : ` <span class="hint">· ${P.chords.filter(Boolean).length}/${P.chords.length} akor</span>`);
}

// ---------------------------------------------------------------- SONRAKİ AKOR
function suggestFor(target) {
  const hist = historyAt(target), mode = S.set.mode, after = S.prog.chords.slice(target + 1).find(Boolean);
  let list = Model.suggestNext(S.model, hist, mode, 14);
  if (after) { // araya akor koyuyorsak sonraki akorla da uyumlu olsun
    const full = S.model.predict(hist, mode, { extra: [after] });
    const rescored = full.slice(0, 40).map((it) => { const nx = S.model.predict([...hist, it.key], mode, { extra: [after] }).find((x) => x.key === after); return { it, s: it.p * Math.sqrt(nx ? nx.p : 1e-4) }; });
    const z = rescored.reduce((a, r) => a + r.s, 0) || 1;
    rescored.sort((a, b) => b.s - a.s);
    const baseList = Model.suggestNext(S.model, hist, mode, 80);
    list = rescored.slice(0, 14).map((r) => { const base = baseList.find((x) => x.key === r.it.key); return { ...base, p: r.s / z, reasons: [{ kind: 'theory', text: 'Önceki ve sonraki akorla uyumlu' }, ...base.reasons.slice(0, 1)] }; });
  }
  return list;
}
function renderNext() {
  const t = targetSpan(), box = $('#nextList');
  if (t == null) { box.innerHTML = ''; $('#nextFor').textContent = ''; $('#nextHint').textContent = 'Progression dolu. Bir akora tıklayıp yerine başka öneri koyabilir ya da "Öner" ile tam progression isteyebilirsin.'; return; }
  const hist = historyAt(t), list = suggestFor(t);
  $('#nextFor').textContent = hist.length ? `${t + 1}. yuva · ${hist.slice(-3).map(nameOf).join(' → ')} → ?` : `${t + 1}. yuva · açılış akoru`;
  const trained = S.model.trained;
  $('#nextHint').textContent = trained ? `Zevk verin: ${trained} şarkı${S.lib.picks.length ? ' + ' + S.lib.picks.length + ' seçim' : ''}. Beğendiğin akoru seçtikçe öneriler sana göre kayar.` : 'Kütüphane boş: öneriler genel pop / rock / caz kalıplarına dayanıyor. Şarkı ekledikçe sana göre şekillenir.';
  const maxP = Math.max(...list.map((x) => x.p), 0.0001);
  box.innerHTML = list.map((it, i) => {
    const tags = it.reasons.map((r) => `<span class="${{ user: 'u', theory: 't', surprise: 's', color: 'c' }[r.kind] || 't'}" title="${esc(r.text)}">${{ user: '🎧', theory: '📚', surprise: '✨', color: '🎨' }[r.kind] || ''} ${esc(r.text.length > 34 ? r.text.slice(0, 33) + '…' : r.text)}</span>`).join('');
    return `<div class="chip" role="button" tabindex="0" data-key="${esc(it.key)}" title="${esc(it.reasons.map((r) => r.text).join(' · '))}"><button class="au" data-au="${esc(it.key)}" title="Dinle" aria-label="${esc(nameOf(it.key))} dinle">▶</button><div><span class="cn">${esc(nameOf(it.key))}</span><span class="cr">${esc(Model.roman(it.tok))}</span></div><div class="pb"><i style="width:${Math.round((it.p / maxP) * 100)}%"></i></div><div class="tg"><b>%${Math.round(it.p * 100)}</b>${tags}</div></div>`;
  }).join('');
}
function placeKey(key, via) {
  const t = targetSpan(); if (t == null) { say('Önce bir akor yuvası seç ya da progression\'ı temizle.', true); return; }
  const hist = historyAt(t);
  mutate(() => {
    S.prog.chords[t] = key; S.prog.locks[t] = true; S.cands = [];
    if (via === 'suggest') { S.lib.picks.push({ ctx: hist.slice(-3), next: key, mode: S.set.mode }); if (S.lib.picks.length > 400) S.lib.picks.shift(); rebuildModel(); }
    S.sel = null; const e = S.prog.chords.findIndex((k) => !k); S.sel = e < 0 ? null : e;
  });
  say(`${nameOf(key)} (${romanOf(key)}) ${t + 1}. yuvaya konuldu.`);
}
function putFromText() {
  const el = $('#inChordText'), ch = C.parseChord(el.value);
  if (!ch) { say(`"${el.value}" akor olarak anlaşılamadı (örn. Am, F#m7, Bb, G/B, Csus4).`, true); return; }
  const key = Model.tokKey(Model.toToken(ch, S.set.tonic)); el.value = '';
  placeKey(key, 'typed');
}
function bindNext() {
  const list = $('#nextList');
  list.addEventListener('click', (e) => {
    const au = e.target.closest('[data-au]');
    if (au) { e.stopPropagation(); const t = targetSpan(), hist = t == null ? [] : historyAt(t); previewKeys([...hist.slice(-1), au.dataset.au]); return; }
    const chip = e.target.closest('.chip'); if (chip) placeKey(chip.dataset.key, 'suggest');
  });
  list.addEventListener('keydown', (e) => { const chip = e.target.closest('.chip'); if (chip && (e.key === 'Enter' || e.key === ' ') && e.target === chip) { e.preventDefault(); placeKey(chip.dataset.key, 'suggest'); } });
}

// ---------------------------------------------------------------- TAM PROGRESSION
function genCands(more) {
  const P = S.prog, n = P.chords.length;
  if (n > MAX_SLOTS) { say(`Bu ritimde ${n} akor yuvası var (en fazla ${MAX_SLOTS}). "Ölçüde bir" değişimini ya da daha kısa bir uzunluk seç.`, true); return; }
  if (more) S.seed++;
  const fixed = P.chords.map((k, i) => (P.locks[i] ? k : null));
  const t0 = performance.now();
  const res = Model.generateProgressions(S.model, { mode: S.set.mode, n, count: 6, adventure: S.set.adv, seed: S.seed, loop: S.set.loop, fixed });
  S.cands = res.map((p) => ({ ...p, liked: false, id: Math.random().toString(36).slice(2) }));
  renderCands(); persist();
  say(S.cands.length ? `${S.cands.length} progression önerildi (${Math.round(performance.now() - t0)} ms).` : 'Bu kısıtlarla progression bulunamadı; bazı kilitleri aç.', !S.cands.length);
}
function candProg(c) { const pr = clone(S.prog); pr.chords = c.keys.slice(); return pr; }
function renderCands() {
  const box = $('#candList');
  $('#progFor').textContent = `${S.prog.chords.length} akor · ${S.set.mode === 'minor' ? 'minör' : 'majör'} · macera ${Math.round(S.set.adv * 100)}`;
  const lk = S.prog.locks.filter(Boolean).length;
  $('#genHint').textContent = lk ? `${lk} kilitli akor korunur` : '';
  if (!S.cands.length) { box.innerHTML = '<p class="hint">"Öner" ile zevkine göre tam progression al. Kilitli (🔒) akorlar korunur, gerisi tamamlanır.</p>'; return; }
  box.innerHTML = S.cands.map((c, ci) => `<div class="cand${c.liked ? ' liked' : ''}" data-ci="${ci}"><div class="ch">${c.keys.map((k) => `<span>${esc(nameOf(k))}</span><em>${esc(romanOf(k))}</em>`).join('')}</div><div class="mt"><span class="tier">${esc(c.tier)}</span>${c.reasons.map((r) => `<span>${esc(r)}</span>`).join('')}<span class="grow"></span><button data-act="play" title="Dinle">▶</button><button data-act="use">Kullan</button><button data-act="like" title="Beğendim: zevk verine ekle" aria-pressed="${c.liked}">${c.liked ? '♥' : '👍'}</button><button data-act="dislike" title="Beğenmedim: benzerlerini azalt">👎</button></div></div>`).join('');
}
function songFromProg(keys, title, source, rating = 4) {
  const seq = keys.map((k, i) => ({ ...Model.keyTok(k), bars: Math.round(barsOfSpan(S.prog, i) * 100) / 100 || 1 }));
  return Model.makeSong({ title, tonic: S.set.tonic, mode: S.set.mode, seq, bpm: S.prog.bpm, meter: S.prog.meter, rating, source });
}
function bindCands() {
  $('#candList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const ci = +b.closest('.cand').dataset.ci, c = S.cands[ci]; if (!c) return;
    if (b.dataset.act === 'play') { playProg(candProg(c), { main: false, loop: false }); return; }
    if (b.dataset.act === 'use') {
      mutate(() => { for (let i = 1; i < c.keys.length; i++) { S.lib.picks.push({ ctx: c.keys.slice(Math.max(0, i - 3), i), next: c.keys[i], mode: S.set.mode }); } if (S.lib.picks.length > 400) S.lib.picks.splice(0, S.lib.picks.length - 400); S.prog.chords = c.keys.slice(); S.sel = null; });
      rebuildModel(); renderNext(); say('Progression zaman çizelgesine yerleşti. Vuruşları sürükleyerek oturtabilirsin.'); return;
    }
    if (b.dataset.act === 'like') {
      if (c.liked) return;
      c.liked = true; S.lib.songs.push(songFromProg(c.keys, 'Beğeni · ' + c.keys.map(romanOf).join('–'), 'like'));
      rebuildModel(); renderCands(); renderNext(); persist(); say('Beğenin zevk verine eklendi; sonraki öneriler buna göre kayar.'); return;
    }
    if (b.dataset.act === 'dislike') {
      S.lib.dislikes.push({ seq: c.keys, mode: S.set.mode }); if (S.lib.dislikes.length > 300) S.lib.dislikes.shift();
      S.cands.splice(ci, 1); rebuildModel(); renderCands(); renderNext(); persist(); say('Anlaşıldı: bu geçişlerin ağırlığı azaldı.');
    }
  });
}
function saveProgToLibrary() {
  if (!filled()) { say('Önce progression\'ın bütün akorlarını doldur.', true); return; }
  S.lib.songs.push(songFromProg(S.prog.chords, 'Benim · ' + S.prog.chords.map(romanOf).join('–'), 'saved'));
  rebuildModel(); renderNext(); persist(); say('Progression kütüphanene eklendi (4 yıldız ağırlığıyla).');
  if (S.tab === 'library') renderLibrary();
}

// ---------------------------------------------------------------- DIŞA AKTARIM
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
function exportMidi() {
  if (!S.prog.chords.some(Boolean)) { say('Önce en az bir akor koy.', true); return; }
  const P = S.prog, m = Rh.meterInfo(P.meter), vs = voicings(P.chords, S.set.tonic), notes = [], bass = [], texts = [], first = new Set(), q = (u) => u / 8;
  P.hits.forEach((h) => {
    const v = vs[h.span]; if (!v) return;
    const re = first.has(h.span); first.add(h.span);
    if (!re) texts.push({ q: q(h.t), text: nameOf(P.chords[h.span]) });
    for (const mi of v.upper) notes.push({ q0: q(h.t), q1: q(h.t + h.d), midi: mi, vel: re ? 62 : 80 });
    bass.push({ q0: q(h.t), q1: q(h.t + h.d), midi: v.bass, vel: re ? 60 : 84 });
  });
  const bytes = C.writeMidi({ quarterBpm: (P.bpm * m.bpmU) / 8, meter: P.meter, tracks: [{ name: 'Akorlar', channel: 0, program: 0, notes, texts }, { name: 'Bas (kök)', channel: 1, program: 33, notes: bass }] });
  download(new Blob([bytes], { type: 'audio/midi' }), 'akor-oneri.mid');
  say('MIDI dışa aktarıldı (akorlar + kök bas, vuruşlar 1/32 ızgarada).');
}
function progText() {
  const P = S.prog, byBar = Array.from({ length: P.bars }, () => []), seen = new Set(), lines = [`# Akor Öneri · ${C.keyName(S.set.tonic, S.set.mode)} · ${Rh.patternById(P.patternId).name}`, `Tempo: ${P.bpm} BPM · Ölçü: ${P.meter}`, '# ' + P.chords.map(romanOf).join(' – '), ''];
  P.hits.forEach((h) => { if (seen.has(h.span)) return; seen.add(h.span); const nm = nameOf(P.chords[h.span]); if (nm === '?') return; const a = byBar[Math.min(P.bars - 1, h.bar)]; if (a[a.length - 1] !== nm) a.push(nm); });
  let prev = '?'; const bars = byBar.map((a) => { const x = a.length ? a : [prev]; prev = x[x.length - 1]; return x.slice(0, 2).join(' '); });
  for (let i = 0; i < bars.length; i += 4) lines.push('| ' + bars.slice(i, i + 4).join(' | ') + ' |');
  return lines.join('\n');
}
function exportText() {
  const txt = progText();
  try { navigator.clipboard.writeText(txt).catch(() => {}); } catch (e) { /* izin yok */ }
  download(new Blob([txt], { type: 'text/plain;charset=utf-8' }), 'akor-oneri.txt');
  say('Akor şablonu (.txt) indirildi ve panoya kopyalandı; "Şarkı ekle"ye yapıştırabilirsin.');
}

// ---------------------------------------------------------------- KÜTÜPHANE
let draftTimer = 0;
function parseDraft() {
  const text = $('#libText').value.trim(), msg = $('#libMsg'), add = $('#btnLibAdd');
  S.draft = null; add.disabled = true;
  if (!text) { msg.textContent = ''; return; }
  const kv = $('#libKey').value, key = kv === 'auto' ? null : { tonic: +kv.split(':')[0], mode: kv.split(':')[1] };
  const r = Model.songFromChart(text, { meter: $('#libMeter').value, title: $('#libTitle').value.trim() || 'Adsız', key, source: S.draftSource || 'chart' });
  if (r.error) { msg.textContent = '⚠ ' + r.error; msg.classList.add('err'); return; }
  msg.classList.remove('err'); S.draft = r;
  const n = r.song.seq.length;
  msg.textContent = `${n} akor · ${C.keyName(r.song.tonic, r.song.mode)}${key ? '' : ' (otomatik)'}${r.meta.bpm ? ' · ' + r.meta.bpm + ' BPM' : ''}${r.warnings.length ? ' · ⚠ ' + r.warnings[0] : ''}`;
  add.disabled = n < 2;
  if (n < 2) msg.textContent += ' — en az 2 farklı akor gerekli.';
}
async function importFile(file) {
  const name = file.name, base = name.replace(/\.[^.]+$/, ''), msg = $('#libMsg');
  if (!$('#libTitle').value.trim()) $('#libTitle').value = base;
  S.draftSource = 'chart';
  const setText = (t, info, key) => { $('#libText').value = t; if (key) $('#libKey').value = `${key.tonic}:${key.mode}`; else $('#libKey').value = 'auto'; parseDraft(); if (info) { msg.textContent = info + ' · ' + msg.textContent; } };
  try {
    if (/\.(txt|chart)$/i.test(name)) { setText(await file.text(), ''); return; }
    if (/\.(mid|midi)$/i.test(name)) {
      const r = C.chartFromMidi(new Uint8Array(await file.arrayBuffer()));
      if (r.error) { msg.textContent = '⚠ ' + r.error; return; }
      if (r.meta && C.METERS[r.meta.meter]) $('#libMeter').value = r.meta.meter;
      S.draftSource = 'midi';
      setText(Model.chartText(r.cells, { header: `Tempo: ${r.meta.bpm} BPM · Ölçü: ${r.meta.meter}` }), r.source === 'names' ? 'MIDI akor adlarından' : 'MIDI notalarından tanındı', null); return;
    }
    if (/\.json$/i.test(name)) {
      const j = JSON.parse(await file.text());
      if (Array.isArray(j.songs) && j.v) { msg.textContent = 'Bu bir yedek dosyası: "Geri yükle" düğmesini kullan.'; return; }
      if (!Array.isArray(j.chordLocks) || !j.chordLocks.length) { msg.textContent = '⚠ Bu projede kilitli akor yok (Mini DAW\'da akorları kilitle ya da şablon olarak dışa aktar).'; return; }
      const cells = j.chordLocks.filter((l) => l.chord).map((l) => ({ bar: l.bar, half: l.half ?? null, chord: l.chord })).sort((a, b) => a.bar - b.bar || (a.half || 0) - (b.half || 0));
      const sec = (j.sections || []).find((s) => s.tonic != null), meter = j.settings && C.METERS[j.settings.meter] ? j.settings.meter : '4/4';
      $('#libMeter').value = meter; S.draftSource = 'daw';
      setText(Model.chartText(cells, { header: `Tempo: ${(j.settings && j.settings.bpm) || 100} BPM · Ölçü: ${meter}` }), 'Mini DAW projesi', sec ? { tonic: sec.tonic, mode: sec.mode } : null); return;
    }
    // ses: hazır miks
    msg.textContent = 'Miks çözümleniyor (tempo · ölçü başı · akorlar)…';
    await new Promise((r) => setTimeout(r, 30));
    const buf = await ensureCtx().decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels; }
    const r = C.analyzeMix(mono, buf.sampleRate, { meter: $('#libMeter').value });
    if (r.error) { msg.textContent = '⚠ Miks çözülemedi: ' + r.error; return; }
    S.draftSource = 'mix';
    setText(Model.chartText(r.cells, { header: `Tempo: ${r.meta.bpm} BPM · Ölçü: ${r.meta.meter}` }), `Miks çözüldü (güven %${Math.round(r.confidence * 100)}); akorları kontrol et`, r.key);
  } catch (e) { msg.textContent = '⚠ Dosya işlenemedi: ' + e.message; }
}
function addDraft() {
  const d = S.draft; if (!d) return;
  d.song.title = $('#libTitle').value.trim() || d.song.title; d.song.rating = 3;
  S.lib.songs.push(d.song); S.draft = null; S.draftSource = null;
  $('#libText').value = ''; $('#libTitle').value = ''; $('#btnLibAdd').disabled = true;
  rebuildModel(); renderLibrary(); renderNext(); persist();
  $('#libMsg').classList.remove('err'); $('#libMsg').textContent = `"${d.song.title}" eklendi: ${d.song.seq.length} akor. Puanını aşağıdan değiştirebilirsin.`;
  say('Şarkı kütüphaneye eklendi; model yeniden eğitildi.');
}
function renderProfile() {
  const pr = Model.tasteProfile(S.model), el = $('#profile');
  if (!pr.trained) { el.innerHTML = `<p class="hint">Henüz eğitim verisi yok: öneriler genel pop / rock / caz kalıplarından geliyor. Şarkı ekle ya da beğendiğin progressionlara 👍 ver; profil burada belirir.</p>`; return; }
  const sp = Model.suggestPattern(pr), spName = sp ? Rh.patternById(sp).name : null;
  el.innerHTML = `<div class="prof"><dl>
    <dt>Eğitim</dt><dd>${pr.trained} şarkı / beğeni${S.lib.picks.length ? ` + ${S.lib.picks.length} seçim` : ''}${S.lib.dislikes.length ? `, ${S.lib.dislikes.length} beğenilmeyen` : ''}</dd>
    <dt>En sevdiğin geçişler</dt><dd class="tags">${pr.top.map((t) => `<span>${esc(t.from)} → ${esc(t.to)}</span>`).join('')}</dd>
    <dt>Açılışlar</dt><dd class="tags">${pr.topStarts.map((t) => `<span>${esc(t.name)}</span>`).join('')}</dd>
    <dt>Ortalama akor süresi</dt><dd>${pr.avgBarsPerChord.toFixed(2)} ölçü${spName ? ` · uygun ritim: <b>${esc(spName)}</b> <button class="linkbtn" id="btnApplyPattern">uygula</button>` : ''}</dd>
    <dt>7'li / 9'lu akor payı</dt><dd>%${Math.round(pr.seventhShare * 100)}</dd>
    <dt>Tondışı (ödünç) akor payı</dt><dd>%${Math.round(pr.offKeyShare * 100)}</dd></dl></div>`;
  const ap = $('#btnApplyPattern'); if (ap) ap.onclick = () => { mutate(() => { S.prog.patternId = sp; S.prog.change = Rh.patternById(sp).change; S.prog.edited = false; Rh.relayout(S.prog); S.cands = []; }); say(`Vuruş ritmi "${spName}" olarak ayarlandı.`); };
}
function renderSongs() {
  const box = $('#songs'), songs = S.lib.songs;
  $('#songsFor').textContent = songs.length ? `${songs.length} kayıt` : '';
  if (!songs.length) { box.innerHTML = '<p class="hint">Henüz şarkı yok.</p>'; return; }
  box.innerHTML = songs.map((s, i) => {
    const on = s.enabled !== false && Math.round(s.rating ?? 3) > 1;
    const chords = s.seq.slice(0, 16).map((t) => spell(t, s.tonic ?? 0, C.keyUsesFlats(s.tonic ?? 0, s.mode))).join(' · ');
    const stars = [1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= Math.round(s.rating ?? 3) ? 'on' : ''}" aria-label="${n} yıldız">★</button>`).join('');
    return `<div class="song${on ? '' : ' off'}" data-i="${i}"><div><span class="t">${esc(s.title)}</span> <span class="k">${esc(C.keyName(s.tonic ?? 0, s.mode))} · ${s.seq.length} akor${s.source === 'like' ? ' · ♥ beğeni' : s.source === 'saved' ? ' · ♥ kaydedilen' : ''}</span></div><div class="stars">${stars}</div><div class="cr">${esc(chords)}${s.seq.length > 16 ? ' …' : ''} <span class="hint">· ${esc(s.seq.slice(0, 8).map((t) => Model.roman(t)).join(' '))}</span></div><div class="row"><label class="chk"><input type="checkbox" data-en ${s.enabled !== false ? 'checked' : ''}> eğitimde kullan</label><button data-open>Zaman çizelgesine aç</button><button class="danger" data-del>Sil</button></div></div>`;
  }).join('');
}
function renderLibrary() { renderProfile(); renderSongs(); }
function bindLibrary() {
  for (const id of ['#libText', '#libTitle']) $(id).oninput = () => { clearTimeout(draftTimer); draftTimer = setTimeout(parseDraft, 200); };
  $('#libKey').onchange = parseDraft; $('#libMeter').onchange = parseDraft;
  $('#libFile').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await importFile(f); };
  $('#btnLibAdd').onclick = addDraft;
  $('#songs').addEventListener('click', (e) => {
    const row = e.target.closest('.song'); if (!row) return; const s = S.lib.songs[+row.dataset.i]; if (!s) return;
    if (e.target.dataset.star) { s.rating = +e.target.dataset.star; rebuildModel(); renderLibrary(); renderNext(); persist(); return; }
    if (e.target.dataset.del != null) { S.lib.songs.splice(+row.dataset.i, 1); rebuildModel(); renderLibrary(); renderNext(); persist(); return; }
    if (e.target.dataset.open != null) {
      mutate(() => { S.set.tonic = s.tonic ?? 0; S.set.mode = s.mode; const n = S.prog.chords.length; S.prog.chords = Array.from({ length: n }, (_, i) => (s.seq[i] ? Model.tokKey(s.seq[i]) : null)); S.prog.locks = S.prog.chords.map(() => true); S.sel = null; S.cands = []; });
      setTab('suggest'); say(`"${s.title}" zaman çizelgesine açıldı (${Math.min(s.seq.length, S.prog.chords.length)} akor).`);
    }
  });
  $('#songs').addEventListener('change', (e) => { if (e.target.dataset.en == null) return; const row = e.target.closest('.song'); S.lib.songs[+row.dataset.i].enabled = e.target.checked; rebuildModel(); renderLibrary(); renderNext(); persist(); });
  $('#btnExport').onclick = () => { download(new Blob([JSON.stringify({ v: 1, songs: S.lib.songs, dislikes: S.lib.dislikes, picks: S.lib.picks }, null, 1)], { type: 'application/json' }), 'akor-oneri-yedek.json'); say('Kütüphane yedeği indirildi.'); };
  $('#libImport').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || !Array.isArray(j.songs)) throw new Error('Yedek dosyası değil');
      const have = new Set(S.lib.songs.map((s) => s.id));
      const add = j.songs.filter((s) => s && Array.isArray(s.seq) && s.seq.every((t) => Number.isInteger(t.rel) && typeof t.q === 'string') && !have.has(s.id));
      S.lib.songs.push(...add);
      if (Array.isArray(j.dislikes)) S.lib.dislikes.push(...j.dislikes.filter((d) => d && Array.isArray(d.seq)));
      if (Array.isArray(j.picks)) S.lib.picks.push(...j.picks.filter((p) => p && Array.isArray(p.ctx)));
      rebuildModel(); renderLibrary(); renderNext(); persist(); say(`${add.length} şarkı yedekten eklendi.`);
    } catch (err) { say('Yedek okunamadı: ' + err.message, true); }
  };
  $('#btnWipe').onclick = () => { if (!confirm('Bütün şarkılar, beğeniler ve seçimler silinsin mi? Bu geri alınamaz.')) return; S.lib = { songs: [], dislikes: [], picks: [] }; S.cands = []; rebuildModel(); renderLibrary(); renderNext(); persist(); say('Kütüphane temizlendi.'); };
}

// ---------------------------------------------------------------- BAŞLANGIÇ
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (e.key.toLowerCase() === 'z' && tag !== 'input' && tag !== 'textarea') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (e.key.toLowerCase() === 'y' && tag !== 'input' && tag !== 'textarea') { e.preventDefault(); redo(); }
    return;
  }
  if (e.key === ' ' && !['input', 'textarea', 'select', 'button'].includes(tag) && !e.target.closest('.hit, .chip')) { e.preventDefault(); togglePlay(); }
});
restore(); initControls(); bindControls(); bindTL(); bindNext(); bindCands(); bindLibrary();
rebuildModel(); syncControls(); renderTL(); renderRomans(); renderNext(); renderCands();
$('#btnUndo').disabled = true; $('#btnRedo').disabled = true;
window.__rec = { S, C, Model, Rh, spell, nameOf, afterChange, placeKey, genCands, rebuildModel, renderLibrary, mutate, progText, voicings, progEvents, renderAudio, parseDraft };
say('Hazır. Bir akor seç ya da "Öner" de.');
})();
