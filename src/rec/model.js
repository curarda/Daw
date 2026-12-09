// ---------------------------------------------------------------- AKOR ÖNERİ MODELİ (DOM'suz)
// Akorlar tonik'e göre (derece + kalite) tutulur: Am-F-C-G ile Dm-Bb-F-C aynı şarkıdır. Model iki kaynağı birleştirir:
//   1) teori önsel dağılımı (kök hareketi, diyatonik uyum, çözülüm) — kütüphane boşken de makul öneri verir
//   2) kullanıcının şarkıları, beğenileri, seçimleri: Witten-Bell geri çekilmeli 1-3'lü n-gram, şarkı puanıyla ağırlıklı
// Beğenilmeyen progressionlar (dislikes) ve seçilmeyen yollar yalnız küçük bir ceza verir; yeni veri geldikçe model yeniden eğitilir.
(function (root) {
const mod12 = (n) => ((n % 12) + 12) % 12;
const C = () => root.Core;
const MAX_ORDER = 3, START = '<s>';
const MINORISH = new Set(['m', 'dim', 'm7', 'm7b5', 'dim7', 'm6', 'mMaj7', 'm9', 'madd9']);
const DEG = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
const SUFFIX = { '': '', m: '', dim: '°', aug: '+', maj7: 'maj7', m7: '7', '7': '7', sus2: 'sus2', sus4: 'sus4', add9: 'add9', madd9: 'add9', m7b5: 'ø7', dim7: '°7', '6': '6', m6: '6', mMaj7: 'maj7', '9': '9', m9: '9', maj9: 'maj9', '5': '5' };
const tokKey = (t) => `${t.rel}:${t.q}`;
const keyTok = (k) => { const i = k.indexOf(':'); return { rel: +k.slice(0, i), q: k.slice(i + 1) }; };
const toToken = (chord, tonic) => ({ rel: mod12(chord.root - tonic), q: chord.q });
const fromToken = (t, tonic) => ({ root: mod12(t.rel + tonic), q: t.q, bass: null });
function roman(t) {
  let d = DEG[t.rel];
  if (MINORISH.has(t.q)) d = d.replace(/[IV]+/, (s) => s.toLowerCase());
  return d + (SUFFIX[t.q] ?? t.q);
}
const SCALE = { major: new Set([0, 2, 4, 5, 7, 9, 11]), minor: new Set([0, 2, 3, 5, 7, 8, 10]) };
const IVS = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], '7': [0, 4, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 2], madd9: [0, 3, 7, 2], m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], mMaj7: [0, 3, 7, 11], '9': [0, 4, 7, 10, 2], m9: [0, 3, 7, 10, 2], maj9: [0, 4, 7, 11, 2], '5': [0, 7] };
const chordPcs = (t) => (IVS[t.q] || IVS['']).map((i) => mod12(t.rel + i));

// ---------------------------------------------------------------- TEORİ ÖNSELİ
const T = (rel, q = '') => ({ rel, q });
const VOCAB = {
  major: [T(0), T(2, 'm'), T(4, 'm'), T(5), T(7), T(9, 'm'), T(11, 'dim'), T(0, 'maj7'), T(2, 'm7'), T(4, 'm7'), T(5, 'maj7'), T(7, '7'), T(9, 'm7'), T(11, 'm7b5'),
    T(10), T(8), T(5, 'm'), T(3), T(2, '7'), T(4, '7'), T(9, '7'), T(0, '7'), T(7, 'sus4'), T(0, 'add9'), T(5, 'add9'), T(2), T(9), T(0, 'sus2'), T(2, 'sus4')],
  minor: [T(0, 'm'), T(2, 'dim'), T(3), T(5, 'm'), T(7, 'm'), T(8), T(10), T(7), T(7, '7'), T(0, 'm7'), T(3, 'maj7'), T(5, 'm7'), T(7, 'm7'), T(8, 'maj7'), T(10, '7'), T(2, 'm7b5'),
    T(5), T(0), T(1), T(0, 'madd9'), T(11, 'dim'), T(9, 'dim'), T(4, '7'), T(0, 'sus4')],
};
const MOTION = [0.1, 0.15, 0.55, 0.5, 0.45, 1.0, 0.25, 0.85, 0.5, 0.75, 0.55, 0.2]; // +yarım ses cinsinden kök hareketi
const BORROWED = { major: new Set(['10:', '8:', '5:m', '3:', '10:maj7', '8:maj7', '5:m7']), minor: new Set(['5:', '7:', '7:7', '0:', '11:dim', '7:m', '4:7']) };
// yaygın pop / rock kullanımına göre hedef tercihleri (teori taban ağırlığını çarpar)
const COMMON = {
  major: { '5:': 1.3, '7:': 1.25, '9:m': 1.3, '2:m': 0.95, '4:m': 0.75, '10:': 0.9, '5:m': 0.7 },
  minor: { '10:': 1.45, '8:': 1.4, '5:m': 1.2, '3:': 1.3, '7:m': 0.5, '7:': 0.9, '7:7': 0.8, '2:dim': 0.5 },
};
const SECONDARY = new Set(['2:7', '4:7', '9:7', '0:7', '7:7', '11:7']);
const QUALITY_W = { '': 1, m: 1, '7': 0.45, maj7: 0.4, m7: 0.45, dim: 0.4, aug: 0.1, sus2: 0.3, sus4: 0.35, add9: 0.35, madd9: 0.3, m7b5: 0.35, dim7: 0.2, '6': 0.2, m6: 0.2, mMaj7: 0.15, '9': 0.25, m9: 0.25, maj9: 0.25, '5': 0.05 };
function inKeyFactor(t, mode) {
  const k = tokKey(t), sc = SCALE[mode];
  const pcs = chordPcs(t), frac = pcs.filter((p) => sc.has(p)).length / pcs.length;
  if (frac === 1) return 1;
  if (BORROWED[mode].has(k)) return 0.5;
  if (SECONDARY.has(k)) return 0.45;
  return frac >= 0.75 ? 0.3 : 0.1;
}
const tonicQ = (mode) => (mode === 'minor' ? 'm' : '');
function theoryWeight(prev, next, mode) {
  let w;
  if (!prev) { // açılış
    if (next.rel === 0 && (next.q === tonicQ(mode) || (mode === 'major' && next.q === 'maj7') || (mode === 'minor' && next.q === 'm7'))) w = 4;
    else if (mode === 'major') w = { 9: 1.0, 5: 0.8, 2: 0.4, 7: 0.45 }[next.rel] ?? 0.12;
    else w = { 8: 0.8, 5: 0.6, 3: 0.4, 10: 0.4 }[next.rel] ?? 0.12;
    return w * Math.min(1, inKeyFactor(next, mode) + 0.15) * (QUALITY_W[next.q] ?? 0.2);
  }
  const iv = mod12(next.rel - prev.rel);
  w = MOTION[iv];
  if (iv === 0) w = prev.q === next.q ? 0.02 : 0.2;
  if ((prev.q === '7' || prev.q === '9') && iv === 5) w *= 2.2;
  if (prev.rel === 7 && (prev.q === '' || prev.q === '7' || prev.q === 'sus4') && next.rel === 0) w *= 1.8;
  if (prev.q === 'sus4' && iv === 0) w = 0.9;
  if (next.rel === 0 && (next.q === tonicQ(mode) || next.q === 'maj7' || next.q === 'm7')) w *= 1.4;
  return w * inKeyFactor(next, mode) * (QUALITY_W[next.q] ?? 0.2) * (COMMON[mode][tokKey(next)] ?? 1);
}

// genel pop / rock / caz kalıpları: kütüphane boşken tanıdık, deyimsel öneri verir; kullanıcı verisi geldikçe ağırlığı düşer
const STARTER = {
  major: ['0 7 9:m 5', '0 9:m 5 7', '9:m 5 0 7', '0 5 7 5', '0 5 9:m 7', '0 4:m 5 7', '0 10 5 0', '0 5 10 5', '2:m7 7:7 0:maj7 9:m7', '0:maj7 9:m7 2:m7 7:7',
    '5 7 4:m 9:m', '0 5 0 7', '0 8 10 0', '0 7 5 0', '0 4:7 5 5:m', '5 0 7 9:m', '0 9:m 2:m 7', '0 5 2:m 7'],
  minor: ['0:m 10 8 10', '0:m 8 3 10', '0:m 5:m 7:m 0:m', '0:m 8 10 0:m', '0:m 5:m 10 3', '0:m 3 10 8', '0:m 7:m 8 3', '0:m 10 8 7', '0:m 5:m 7 0:m', '8 10 0:m 0:m',
    '0:m 8 5:m 7', '0:m 5:m 10 0:m', '0:m 2:dim 7:7 0:m', '0:m 10 8 7:7'],
};
const parseTokList = (str) => str.split(' ').map((x) => { const [r, q = ''] = x.split(':'); return { rel: +r, q }; });
const STARTER_SONGS = [...STARTER.major.map((x) => ({ mode: 'major', seq: parseTokList(x) })), ...STARTER.minor.map((x) => ({ mode: 'minor', seq: parseTokList(x) }))];

// ---------------------------------------------------------------- ŞARKI → TOKEN DİZİSİ
// cells: parseChordChart / chartFromMidi hücreleri {bar, half, chord}; ardışık aynı akorlar birleşir, süre ölçü cinsinden
function seqFromCells(cells, tonic) {
  const seq = [];
  for (const c of cells) {
    if (!c || !c.chord) continue;
    const t = toToken(c.chord, tonic), dur = c.half == null ? 1 : 0.5, last = seq[seq.length - 1];
    if (last && last.rel === t.rel && last.q === t.q) last.bars += dur;
    else seq.push({ rel: t.rel, q: t.q, bars: dur });
  }
  return seq;
}
const SONG_WEIGHT = [0, 0, 0.5, 1, 2, 3.5]; // yıldız → eğitim ağırlığı (1 yıldız hiç eğitmez)
const songWeight = (s) => (s.enabled === false ? 0 : SONG_WEIGHT[Math.max(0, Math.min(5, Math.round(s.rating ?? 3)))]);

// ---------------------------------------------------------------- EĞİTİM
class Store { // bağlam anahtarı → { total, next: Map(tok → ağırlık), songs: Map(tok → Set(şarkı adı)) }
  constructor() { this.m = new Map(); }
  get(ctx) { return this.m.get(ctx); }
  add(ctx, tok, w, song) {
    let e = this.m.get(ctx); if (!e) { e = { total: 0, next: new Map(), songs: new Map() }; this.m.set(ctx, e); }
    e.total += w; e.next.set(tok, (e.next.get(tok) || 0) + w);
    if (song) { let s = e.songs.get(tok); if (!s) e.songs.set(tok, (s = new Set())); s.add(song); }
  }
}
const ctxKey = (arr) => arr.join('>');
function buildModel(library = {}, opts = {}) {
  const songs = library.songs || [], picks = library.picks || [], dislikes = library.dislikes || [];
  const strength = opts.strength ?? 1, tau = opts.tau ?? 1.4;
  const stores = { major: Array.from({ length: MAX_ORDER + 1 }, () => new Store()), minor: Array.from({ length: MAX_ORDER + 1 }, () => new Store()) };
  const vocab = { major: new Map(), minor: new Map() }; // modda görülen tokenlar
  const ends = { major: new Map(), minor: new Map() };
  const hr = { bars: 0, chords: 0 }, qual = { total: 0, seventh: 0, offKey: 0 };
  let trained = 0;
  const train = songs.filter((s) => songWeight(s) * strength > 0 && s.seq && s.seq.length >= 2).length;
  const all = [...(opts.starters === false ? [] : STARTER_SONGS.map((x) => ({ ...x, starter: true, rating: 3, title: null }))), ...songs];
  for (const s of all) {
    const w = s.starter ? (train ? 0.12 : 0.35) : songWeight(s) * strength, mode = s.mode === 'minor' ? 'minor' : 'major';
    if (!w || !s.seq || s.seq.length < 2) continue;
    if (!s.starter) trained++;
    const keys = [START, ...s.seq.map(tokKey)];
    const local = new Map(); // şarkı içinde tekrar eden n-gramlar log ile sönümlenir (nakarat döngüsü aşırı ağırlık vermesin)
    for (let i = 1; i < keys.length; i++) for (let k = 0; k <= MAX_ORDER && k <= i; k++) {
      const id = k + '|' + ctxKey(keys.slice(i - k, i)) + '|' + keys[i];
      local.set(id, (local.get(id) || 0) + 1);
    }
    const title = s.starter ? null : s.title || '?';
    for (const [id, c] of local) {
      const [k, ctx, tok] = id.split('|');
      stores[mode][+k].add(ctx, tok, w * (1 + Math.log(c)), title);
    }
    if (!s.starter) for (const t of s.seq) { vocab[mode].set(tokKey(t), (vocab[mode].get(tokKey(t)) || 0) + w); hr.bars += (t.bars || 1) * w; hr.chords += w; qual.total += w; if (['7', 'maj7', 'm7', '9', 'm9', 'maj9', 'm7b5'].includes(t.q)) qual.seventh += w; if (inKeyFactor(t, mode) < 1) qual.offKey += w; }
    if (!s.starter) { const lastK = tokKey(s.seq[s.seq.length - 1]); ends[mode].set(lastK, (ends[mode].get(lastK) || 0) + w); }
  }
  // kullanım sinyalleri (önerilen akorlardan seçilenler): küçük ağırlıklı tek geçiş
  for (const p of picks) {
    const mode = p.mode === 'minor' ? 'minor' : 'major', ctx = [START, ...p.ctx.map((t) => (typeof t === 'string' ? t : tokKey(t)))];
    const next = typeof p.next === 'string' ? p.next : tokKey(p.next), w = 0.3 * strength;
    for (let k = 0; k <= MAX_ORDER && k <= ctx.length; k++) stores[mode][k].add(ctxKey(ctx.slice(ctx.length - k)), next, w, null);
    vocab[mode].set(next, (vocab[mode].get(next) || 0) + w);
  }
  // beğenilmeyenler: bağlam (son akor) → ceza sayacı
  const neg = new Map();
  for (const d of dislikes) {
    const ks = d.seq.map((t) => (typeof t === 'string' ? t : tokKey(t))), mode = d.mode === 'minor' ? 'minor' : 'major';
    for (let i = 1; i < ks.length; i++) { const id = mode + '|' + ks[i - 1] + '>' + ks[i]; neg.set(id, (neg.get(id) || 0) + 1); }
  }
  const model = { stores, vocab, ends, neg, strength, tau, trained, songCount: songs.length, hr, qual };

  // --- olasılık: [bağlam] → Map(tok → p)
  const candidates = (mode, extra) => {
    const set = new Map();
    for (const t of VOCAB[mode]) set.set(tokKey(t), t);
    for (const k of vocab[mode].keys()) if (!set.has(k)) set.set(k, keyTok(k));
    const other = mode === 'major' ? 'minor' : 'major';
    for (const [k] of vocab[other]) if (!set.has(k) && (vocab[other].get(k) || 0) > 0 && inKeyFactor(keyTok(k), mode) >= 0.45) set.set(k, keyTok(k)); // öbür kipte sık kullanılan, bu kipe de yakın akorlar
    if (extra) for (const k of extra) if (!set.has(k)) set.set(k, keyTok(k));
    return set;
  };
  const memo = new Map();
  model.predict = (history, mode, o = {}) => {
    mode = mode === 'minor' ? 'minor' : 'major';
    const hist = history.map((t) => (typeof t === 'string' ? t : tokKey(t))), mk = mode + '|' + hist.join('>') + '|' + (o.extra ? [...new Set(o.extra)].sort().join(',') : '');
    if (memo.has(mk)) return memo.get(mk);
    const res = predictRaw(hist, mode, o);
    if (memo.size > 6000) memo.clear();
    memo.set(mk, res);
    return res;
  };
  const predictRaw = (hist, mode, o) => {
    const full = [START, ...hist], prev = hist.length ? keyTok(hist[hist.length - 1]) : null;
    const cand = candidates(mode, o.extra), keys = [...cand.keys()];
    // taban: teori
    let base = new Map(), z = 0;
    for (const k of keys) { const w = theoryWeight(prev, cand.get(k), mode); base.set(k, w); z += w; }
    for (const k of keys) base.set(k, base.get(k) / (z || 1));
    const parts = { theory: new Map(base), user: new Map(), conf: 0 };
    let P = base;
    const other = mode === 'major' ? 'minor' : 'major';
    for (let k = 0; k <= MAX_ORDER && k <= full.length; k++) {
      const ctx = ctxKey(full.slice(full.length - k));
      const a = stores[mode][k].get(ctx), b = stores[other][k].get(ctx);
      if (!a && !b) continue;
      const total = (a ? a.total : 0) + 0.15 * (b ? b.total : 0);
      const distinct = new Set([...(a ? a.next.keys() : []), ...(b ? b.next.keys() : [])]).size;
      const lambda = Math.min(0.88, total / (total + tau * distinct)); // tek bir şarkıya tamamen kilitlenme: her zaman biraz teori ve diğer bağlamlar kalır
      const nextP = new Map();
      for (const key of keys) {
        const c = (a ? a.next.get(key) || 0 : 0) + 0.15 * (b ? b.next.get(key) || 0 : 0);
        nextP.set(key, lambda * (c / total) + (1 - lambda) * P.get(key));
        parts.user.set(key, c / total); // en yüksek mertebenin ML olasılığı
      }
      parts.conf = Math.max(parts.conf, lambda);
      P = nextP;
    }
    // aynı akor üst üste gelmez (ardışık tekrarlar şarkıda tek akora birleşir): düşük mertebeli dağılımın sızdırdığı payı sıfıra yakın tut
    if (prev && hist.length) { const pk = hist[hist.length - 1]; if (P.has(pk)) { const q = new Map(P); q.set(pk, P.get(pk) * 0.05); P = q; } }
    // olumsuz geri bildirim: ceza
    if (prev && neg.size) {
      let z2 = 0; const q = new Map();
      for (const key of keys) { const n = neg.get(mode + '|' + hist[hist.length - 1] + '>' + key) || 0; const v = P.get(key) / (1 + 0.8 * n); q.set(key, v); z2 += v; }
      for (const key of keys) q.set(key, q.get(key) / z2);
      P = q;
    }
    let zs = 0; for (const key of keys) zs += P.get(key);
    if (zs > 0 && Math.abs(zs - 1) > 1e-12) { const q = new Map(); for (const key of keys) q.set(key, P.get(key) / zs); P = q; } // aday kümesinin dışına sızan kütleyi geri topla
    const out = keys.map((key) => ({ key, tok: cand.get(key), p: P.get(key), theory: parts.theory.get(key), user: parts.user.get(key) || 0 }));
    out.sort((x, y) => y.p - x.p);
    out.conf = parts.conf;
    return out;
  };
  // kullanıcı verisi: bu geçiş hangi şarkılarda var? (ikili ya da üçlü)
  model.whereSeen = (history, key, mode) => {
    mode = mode === 'minor' ? 'minor' : 'major';
    const hist = history.map((t) => (typeof t === 'string' ? t : tokKey(t))), full = [START, ...hist], other = mode === 'major' ? 'minor' : 'major';
    for (let k = Math.min(MAX_ORDER, full.length); k >= 1; k--) {
      const ctx = ctxKey(full.slice(full.length - k)), names = new Set();
      for (const m of [mode, other]) { const e = stores[m][k].get(ctx); const s = e && e.songs.get(key); if (s) s.forEach((n) => names.add(n)); }
      if (names.size) return { order: k, songs: [...names] };
    }
    return null;
  };
  model.theoryOnly = trained === 0 && picks.length === 0;
  return model;
}

// ---------------------------------------------------------------- GEREKÇE
function describeMove(prev, next) {
  if (!prev) return null;
  const iv = mod12(next.rel - prev.rel);
  if ((prev.q === '7' || prev.q === '9') && iv === 5) return 'dominant çözülümü';
  if (prev.rel === 7 && next.rel === 0) return 'V → I çözülümü';
  if (iv === 5) return 'dörtlü yukarı (güçlü hareket)';
  if (iv === 7) return 'beşli yukarı';
  if (iv === 9 || iv === 3) return 'ilişkili akora geçiş';
  if (iv === 2 || iv === 10) return 'tam ses hareket';
  return null;
}
function reasonFor(model, history, item, mode, rank) {
  const where = model.whereSeen(history, item.key, mode);
  const out = [];
  if (where) out.push({ kind: 'user', text: `Kütüphanende ${where.songs.length} şarkıda bu geçiş var: ${where.songs.slice(0, 3).join(', ')}${where.songs.length > 3 ? '…' : ''}` });
  const prev = history.length ? (typeof history[history.length - 1] === 'string' ? keyTok(history[history.length - 1]) : history[history.length - 1]) : null;
  const mv = describeMove(prev, item.tok);
  if (inKeyFactor(item.tok, mode) < 1 && inKeyFactor(item.tok, mode) >= 0.45) out.push({ kind: 'color', text: 'Ödünç / ikincil akor: tonu renklendirir' });
  if (!history.length) out.push({ kind: 'theory', text: item.tok.rel === 0 ? 'Tonik: evi kurar' : 'Tonik dışında açılış: havada başlar' });
  else if (mv) out.push({ kind: 'theory', text: mv });
  if (!out.length) out.push({ kind: 'theory', text: item.theory > item.user ? 'Teoriye uygun geçiş' : 'Zevk profilinden' });
  if (rank >= 6 && item.p < 0.04) out.push({ kind: 'surprise', text: 'Daha az beklenen, sürpriz seçenek' });
  return out;
}
// bir öneri listesi: ilk `n` öğe, gerekçeli
function suggestNext(model, history, mode, n = 10) {
  const list = model.predict(history, mode);
  return list.slice(0, n).map((it, i) => ({ key: it.key, tok: it.tok, p: it.p, userShare: it.user, reasons: reasonFor(model, history, it, mode, i), confidence: list.conf }));
}

// ---------------------------------------------------------------- TAM PROGRESSION ÜRETİMİ
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gumbel = (rng) => -Math.log(-Math.log(Math.max(1e-12, rng())));
// n akor; fixed[i] = kilitli token (anahtar ya da null); adventure 0..1 gürültüyü belirler
function beamOnce(model, { mode, n, fixed, noise, width, rng, loop }) {
  let beams = [{ seq: [], lp: 0, score: 0 }];
  for (let i = 0; i < n; i++) {
    const next = [];
    for (const b of beams) {
      const list = model.predict(b.seq, mode, { extra: fixed.filter(Boolean) });
      const fx = fixed[i];
      const cands = fx ? list.filter((x) => x.key === fx) : list.slice(0, 18);
      for (const c of cands) {
        if (!fx && b.seq.length && b.seq[b.seq.length - 1] === c.key) continue; // aynı akor üst üste yok
        if (!fx && i >= 2 && b.seq[i - 2] === c.key && b.seq[i - 1] === b.seq[i - 2]) continue;
        const lp = b.lp + Math.log(Math.max(1e-9, c.p));
        next.push({ seq: [...b.seq, c.key], lp, score: lp + (noise ? noise * gumbel(rng) : 0) + (fx ? 0 : 0) });
      }
    }
    if (!next.length) return null;
    next.sort((x, y) => y.score - x.score);
    beams = next.slice(0, width);
  }
  if (loop) { // döngü kapanışı: son akordan ilk akora geçiş
    for (const b of beams) { const l = model.predict(b.seq, mode, { extra: [b.seq[0]] }).find((x) => x.key === b.seq[0]); b.score += 0.6 * Math.log(Math.max(1e-6, l ? l.p : 1e-6)); }
    beams.sort((x, y) => y.score - x.score);
  }
  return beams[0];
}
function sequenceQuality(model, seq, mode, loop) {
  let lp = 0;
  for (let i = 0; i < seq.length; i++) { const l = model.predict(seq.slice(0, i), mode, { extra: seq }).find((x) => x.key === seq[i]); lp += Math.log(Math.max(1e-9, l ? l.p : 1e-9)); }
  let closure = 0;
  if (loop) { const l = model.predict(seq, mode, { extra: seq }).find((x) => x.key === seq[0]); closure = Math.log(Math.max(1e-6, l ? l.p : 1e-6)); }
  return { lp, mean: lp / seq.length, closure };
}
// k adet farklı progression: [{ keys, toks, mean, closure, tier, reasons }]
function generateProgressions(model, o) {
  const { mode, n, count = 6, adventure = 0.4, seed = 1, loop = true, width = 12 } = o;
  const fixed = Array.from({ length: n }, (_, i) => (o.fixed && o.fixed[i]) || null);
  const rng = mulberry32(seed >>> 0), out = [], seen = new Set();
  const noise = 0.15 + 1.5 * adventure;
  for (let tries = 0; tries < count * 14 && out.length < count; tries++) {
    const b = beamOnce(model, { mode, n, fixed, noise: tries === 0 && adventure < 0.2 ? 0 : noise, width, rng, loop });
    if (!b) continue;
    const id = b.seq.join(' ');
    if (seen.has(id)) continue;
    seen.add(id);
    const q = sequenceQuality(model, b.seq, mode, loop);
    out.push({ keys: b.seq, toks: b.seq.map(keyTok), mean: q.mean, closure: q.closure, lp: q.lp });
  }
  out.sort((x, y) => (y.mean + 0.35 * y.closure / n) - (x.mean + 0.35 * x.closure / n));
  // zevk uyumu kademesi: aynı parti içinde sıralamaya göre
  out.forEach((p, i) => { const r = out.length > 1 ? i / (out.length - 1) : 0; p.tier = r < 0.34 ? 'Çok tanıdık' : r < 0.67 ? 'Tanıdık' : 'Taze'; });
  if (out.length > 1) out[out.length - 1].tier = 'Sürpriz';
  // gerekçe: kütüphane şarkılarıyla ortak en uzun geçiş
  for (const p of out) {
    const reasons = [], hits = new Map();
    for (let i = 1; i < p.keys.length; i++) { const w = model.whereSeen(p.keys.slice(0, i), p.keys[i], mode); if (w && w.order >= 1) w.songs.forEach((s) => hits.set(s, (hits.get(s) || 0) + 1)); }
    if (hits.size) { const top = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]); reasons.push(`Şuna benziyor: ${top.join(', ')}`); }
    p.reasons = reasons;
  }
  return out;
}

// ---------------------------------------------------------------- ZEVK PROFİLİ
function tasteProfile(model, mode = null) {
  const modes = mode ? [mode] : ['major', 'minor'], trans = new Map(), starts = new Map();
  for (const m of modes) {
    for (const [ctx, e] of model.stores[m][1].m) {
      if (ctx === START) { for (const [k, w] of e.next) starts.set(k, (starts.get(k) || 0) + w); continue; }
      for (const [k, w] of e.next) { const id = ctx + '>' + k; trans.set(id, (trans.get(id) || 0) + w); }
    }
  }
  const top = [...trans.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, w]) => { const [a, b] = id.split('>'); return { from: roman(keyTok(a)), to: roman(keyTok(b)), w }; });
  const topStarts = [...starts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, w]) => ({ name: roman(keyTok(k)), w }));
  const hr = model.hr.chords ? model.hr.bars / model.hr.chords : null;
  return { trained: model.trained, top, topStarts, avgBarsPerChord: hr, seventhShare: model.qual.total ? model.qual.seventh / model.qual.total : null, offKeyShare: model.qual.total ? model.qual.offKey / model.qual.total : null };
}
// kütüphanedeki ortalama akor süresine en uygun vuruş ritmi
function suggestPattern(profile) {
  const a = profile && profile.avgBarsPerChord;
  if (!a) return null;
  if (a >= 1.7) return 'every2';
  if (a >= 0.85) return 'perBar';
  if (a >= 0.6) return 'threeOne';
  if (a >= 0.35) return 'twoPerBar';
  return 'fourPerBar';
}

// ---------------------------------------------------------------- KÜTÜPHANE YARDIMCILARI
let idSeq = 1;
const newId = () => 's' + Date.now().toString(36) + (idSeq++).toString(36);
function makeSong({ title, tonic, mode, cells, seq, bpm, meter, rating = 3, source = 'chart' }) {
  const s = seq || seqFromCells(cells, tonic);
  return { id: newId(), title: title || 'Adsız', tonic, mode: mode === 'minor' ? 'minor' : 'major', bpm: bpm || null, meter: meter || null, rating, enabled: true, seq: s, source, addedAt: Date.now() };
}
function songFromChart(text, { meter = '4/4', title, key = null, rating = 3, source = 'chart' } = {}) {
  const Co = C();
  const r = Co.parseChordChart(String(text || ''), Co.METERS[meter] ? meter : '4/4');
  if (r.errors.length) return { error: r.errors.join(' · ') };
  if (!r.cells.length) return { error: 'Akor bulunamadı.' };
  const k = key || (r.sections.find((s) => s.tonic != null) ? { tonic: r.sections.find((s) => s.tonic != null).tonic, mode: r.sections.find((s) => s.tonic != null).mode } : null) || Co.inferKeyFromChords(r.cells);
  return { song: makeSong({ title, tonic: k.tonic, mode: k.mode, cells: r.cells, bpm: r.meta.bpm, meter: r.meta.meter || meter, rating, source }), warnings: r.warnings, cells: r.cells, key: k, meta: r.meta };
}
// token dizisi / hücreler → "| Am | F | C | G |" metni (ölçü başına satır sığdırma)
function chartText(cells, { flats = false, perLine = 4, header = null } = {}) {
  const Co = C(), byBar = new Map();
  for (const c of cells) { if (!c.chord) continue; const a = byBar.get(c.bar) || []; a[c.half == null ? 0 : c.half] = Co.chordName(c.chord, flats); if (c.half == null) a[1] = undefined; byBar.set(c.bar, a); }
  const bars = [...byBar.keys()].sort((a, b) => a - b), cellsTxt = bars.map((b) => { const a = byBar.get(b); return a[1] ? `${a[0]} ${a[1]}` : a[0]; });
  const lines = [];
  for (let i = 0; i < cellsTxt.length; i += perLine) lines.push('| ' + cellsTxt.slice(i, i + perLine).join(' | ') + ' |');
  return (header ? header + '\n' : '') + lines.join('\n');
}
const Model = { MAX_ORDER, VOCAB, tokKey, keyTok, toToken, fromToken, roman, chordPcs, inKeyFactor, theoryWeight, seqFromCells, songWeight, buildModel, suggestNext, generateProgressions, sequenceQuality, tasteProfile, suggestPattern, describeMove, makeSong, songFromChart, chartText, mulberry32 };
if (typeof module !== 'undefined' && module.exports) module.exports = Model;
root.Rec = Object.assign(root.Rec || {}, { model: Model });
})(typeof window !== 'undefined' ? window : globalThis);
