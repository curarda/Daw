// ---------------------------------------------------------------- AKOR VURUŞ RİTİMLERİ (DOM'suz)
// Zaman birimi: 1/32'lik nota (u). 4'lük = 8 u. Ölçü, vuruş ve BPM birimi ölçüye göre değişir (6/8'de vuruş = noktalı 4'lük = 12 u).
// Bir ritim, bir döngüde (1, 2 ya da 4 ölçü) akorun nerelere vurulduğunu söyler. Her vuruş ya yeni bir akor yuvasıdır ('hit'),
// ya da ölçüde bir değişen akorun yeniden vuruşudur ('bar'). Vuruşlar 1/32 ızgarada elle taşınabilir, uzatılabilir, eklenip silinebilir.
(function (root) {
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const METERS = {
  '4/4':  { barU: 32, beats: [8, 8, 8, 8], bpmU: 8 },
  '3/4':  { barU: 24, beats: [8, 8, 8], bpmU: 8 },
  '2/4':  { barU: 16, beats: [8, 8], bpmU: 8 },
  '5/4':  { barU: 40, beats: [8, 8, 8, 8, 8], bpmU: 8 },
  '6/8':  { barU: 24, beats: [12, 12], bpmU: 12 },
  '9/8':  { barU: 36, beats: [12, 12, 12], bpmU: 12 },
  '12/8': { barU: 48, beats: [12, 12, 12, 12], bpmU: 12 },
  '7/8':  { barU: 28, beats: [8, 8, 12], bpmU: 4 },
};
const METER_IDS = Object.keys(METERS);
function meterInfo(id) {
  const m = METERS[id] || METERS['4/4'];
  const starts = []; let a = 0;
  for (const b of m.beats) { starts.push(a); a += b; }
  return { id: METERS[id] ? id : '4/4', barU: m.barU, beats: m.beats, bpmU: m.bpmU, starts, B: m.beats.length };
}
// beat konumu (kesirli; negatif = ölçü çizgisinden önce, son vuruşun kesri kadar) → ölçü başından birim
function beatPos(m, p) {
  if (p < 0) return -Math.round(-p * m.beats[m.B - 1]);
  const i = Math.min(m.B - 1, Math.floor(p + 1e-9)), f = p - i;
  return m.starts[i] + Math.round(f * m.beats[i]);
}
const eighth = (m, k) => Math.round(k * 4); // sekizlik = 4 u; ölçü dışına taşan konum atılır
const half = (m) => Math.ceil(m.B / 2);
const range = (n) => Array.from({ length: n }, (_, i) => i);
// hits(m) → [[ölçü, ölçü başından birim], ...] (döngü içinde; birim negatifse ölçü çizgisinden önceye itilmiş vuruş)
const B = (m, ...ps) => ps.map((p) => [0, beatPos(m, p)]);
const E = (m, ...ks) => ks.map((k) => [0, eighth(m, k)]).filter((h) => h[1] < m.barU);
const PATTERNS = [
  { id: 'perBar', name: 'Per Bar', tr: 'Her ölçüde bir akor, ölçü başında', cycle: 1, change: 'hit', hits: (m) => B(m, 0) },
  { id: 'pushed', name: 'Pushed', tr: 'Her akor ölçüden yarım vuruş önce gelir', cycle: 1, change: 'hit', hits: (m) => B(m, -0.5) },
  { id: 'pushPairs', name: 'Push Pairs', tr: 'Ölçü başı + ikinci yarıya yarım vuruş önceden giren akor', cycle: 1, change: 'hit', hits: (m) => B(m, 0, half(m) - 0.5) },
  { id: 'push16', name: '16th Push', tr: 'Her akor ölçüden bir 16\'lık önce gelir', cycle: 1, change: 'hit', hits: (m) => B(m, -0.25) },
  { id: 'every2', name: 'Every 2 Bars', tr: 'İki ölçüde bir akor', cycle: 2, change: 'hit', hits: (m) => B(m, 0) },
  { id: 'every2Pushed', name: '2 Bars, Pushed', tr: 'İki ölçüde bir akor, yarım vuruş önceden', cycle: 2, change: 'hit', hits: (m) => B(m, -0.5) },
  { id: 'twoPerBar', name: 'Two per Bar', tr: 'Ölçüde iki akor', cycle: 1, change: 'hit', hits: (m) => B(m, 0, half(m)) },
  { id: 'doublePush', name: 'Double Push', tr: 'Ölçüde iki akor, ikisi de yarım vuruş önceden', cycle: 1, change: 'hit', hits: (m) => B(m, -0.5, half(m) - 0.5) },
  { id: 'fourPerBar', name: 'Four per Bar', tr: 'Her vuruşta bir akor', cycle: 1, change: 'hit', hits: (m) => B(m, ...range(m.B)) },
  { id: 'lss', name: 'Long-Short-Short', tr: 'Uzun – kısa – kısa (4/4\'te 2 + 1 + 1 vuruş)', cycle: 1, change: 'hit', hits: (m) => (m.B >= 3 ? B(m, 0, m.B - 2, m.B - 1) : B(m, 0, 1)) },
  { id: 'ssl', name: 'Short-Short-Long', tr: 'Kısa – kısa – uzun (4/4\'te 1 + 1 + 2 vuruş)', cycle: 1, change: 'hit', hits: (m) => (m.B >= 3 ? B(m, 0, 1, 2) : B(m, 0, 1)) },
  { id: 'threeOne', name: 'Three + One', tr: 'Üç vuruş + bir vuruş', cycle: 1, change: 'hit', hits: (m) => B(m, 0, m.B - 1) },
  { id: 'openBusy', name: 'Open then Busy', tr: 'Bir ölçü tek akor, sonraki ölçü her vuruşta akor', cycle: 2, change: 'hit',
    hits: (m) => [[0, 0], ...range(m.B).map((i) => [1, beatPos(m, i)])] },
  { id: 'slowFast', name: 'Slow to Fast', tr: 'Dört ölçüde giderek hızlanan akor değişimi', cycle: 4, change: 'hit',
    hits: (m) => [[0, 0], [1, 0], [1, beatPos(m, half(m))], [2, 0], [2, beatPos(m, half(m))], [2, beatPos(m, Math.min(m.B - 1, half(m) + Math.ceil((m.B - half(m)) / 2)))], ...range(m.B).map((i) => [3, beatPos(m, i)])] },
  { id: 'turnaround', name: 'Turnaround', tr: 'Üç ölçü tek akor, dördüncü ölçüde iki akorla dönüş', cycle: 4, change: 'hit',
    hits: (m) => [[0, 0], [1, 0], [2, 0], [3, 0], [3, beatPos(m, half(m))]] },
  { id: 'tresillo', name: 'Tresillo', tr: '3 + 3 + 2 sekizlik vuruş kalıbı (ölçüde aynı akor)', cycle: 1, change: 'bar', hits: (m) => E(m, 0, 3, 6, 9) },
  { id: 'charleston', name: 'Charleston', tr: 'Ölçü başı + ikinin "ve"si (ölçüde aynı akor)', cycle: 1, change: 'bar', hits: (m) => E(m, 0, 3) },
  { id: 'habanera', name: 'Habanera', tr: 'Noktalı sekizlik + 16\'lık + iki sekizlik kalıbı (ölçüde aynı akor)', cycle: 1, change: 'bar',
    hits: (m) => range(Math.ceil(m.barU / 16)).flatMap((k) => [0, 3, 4, 6].map((s) => [0, k * 16 + s * 2])).filter((h) => h[1] < m.barU) },
  { id: 'stabs', name: 'Stabs', tr: 'Kısa, senkoplu akor vuruşları (ölçüde aynı akor)', cycle: 1, change: 'bar', gate: 4, hits: (m) => E(m, 0, 3, 5, 7) },
];
const PATTERN_BY_ID = Object.fromEntries(PATTERNS.map((p) => [p.id, p]));
const patternById = (id) => PATTERN_BY_ID[id] || PATTERN_BY_ID.perBar;

// ritim → vuruş listesi: [{ t, d, bar }] (t ve d birim, bar = vuruşun ait olduğu ölçü, 0'dan)
function buildHits(patternId, meterId, bars) {
  const m = meterInfo(meterId), p = patternById(patternId), total = bars * m.barU, raw = [];
  for (let c = 0; c * p.cycle < bars; c++) {
    for (const [b, off] of p.hits(m)) {
      const bar = c * p.cycle + b;
      if (bar >= bars) continue;
      raw.push({ t: bar * m.barU + off, bar });
    }
  }
  raw.sort((a, b) => a.t - b.t || a.bar - b.bar);
  const hits = [];
  for (const h of raw) {
    const t = Math.max(0, h.t);
    if (hits.length && hits[hits.length - 1].t === t) continue; // ilk akorun öne itilmesi 0'a sıkışırsa çakışan vuruş atılır
    hits.push({ t, d: 0, bar: h.bar });
  }
  hits.forEach((h, i) => { const next = i + 1 < hits.length ? hits[i + 1].t : total; h.d = Math.max(1, p.gate ? Math.min(next - h.t, p.gate) : next - h.t); });
  return hits;
}
// vuruşları akor yuvalarına böl: 'hit' = her vuruş yeni yuva; 'bar' = aynı ölçüdeki vuruşlar aynı akoru yeniden vurur
function assignSpans(hits, change) {
  let span = -1, lastBar = -1;
  for (const h of hits) {
    if (change === 'hit' || h.bar !== lastBar || span < 0) span++;
    h.span = span; lastBar = h.bar;
  }
  return span + 1;
}
// yeni ilerleme: boş akor yuvaları + ritimden gelen vuruşlar
function newProg({ meter = '4/4', bpm = 100, bars = 8, patternId = 'perBar', change = null } = {}) {
  const p = patternById(patternId), ch = change || p.change;
  const prog = { meter, bpm, bars, patternId, change: ch, hits: [], chords: [], locks: [] };
  relayout(prog);
  return prog;
}
let hitSeq = 1;
// ritim / ölçü / uzunluk / değişim biçimi değişince vuruşları yeniden kur; akorlar yuva sırasına göre korunur (eksik yuva boş kalır)
function relayout(prog) {
  const keep = prog.chords.slice(), locks = prog.locks.slice();
  const hits = buildHits(prog.patternId, prog.meter, prog.bars);
  const n = assignSpans(hits, prog.change);
  hits.forEach((h) => { h.id = hitSeq++; });
  prog.hits = hits;
  prog.chords = Array.from({ length: n }, (_, i) => keep[i] || null);
  prog.locks = Array.from({ length: n }, (_, i) => !!(keep[i] && locks[i]));
  return prog;
}
// kayıttan / geri alma anlığından gelen vuruş kimliklerini sayaçla çakıştırma
function adopt(prog) { for (const h of prog.hits) { if (!Number.isInteger(h.id)) h.id = hitSeq++; else hitSeq = Math.max(hitSeq, h.id + 1); } return prog; }
const totalU = (prog) => prog.bars * meterInfo(prog.meter).barU;
const secPerU = (prog) => 60 / (prog.bpm * meterInfo(prog.meter).bpmU);
const hitsOfSpan = (prog, span) => prog.hits.filter((h) => h.span === span);
const spanStart = (prog, span) => { const h = hitsOfSpan(prog, span)[0]; return h ? h.t : 0; };
const spanEnd = (prog, span) => { const nx = prog.hits.find((h) => h.span === span + 1); return nx ? nx.t : totalU(prog); };
const nextHitT = (prog, i) => (i + 1 < prog.hits.length ? prog.hits[i + 1].t : totalU(prog));

// vuruşu taşı (başlangıç); komşuların arasında kalır, 1/32 ızgarasına oturur. Önceki vuruşla bitişikse (legato) o da onunla birlikte uzar / kısalır.
function moveHit(prog, i, t) {
  const h = prog.hits[i]; if (!h) return false;
  const prev = prog.hits[i - 1], nextT = nextHitT(prog, i);
  const lo = prev ? prev.t + 1 : 0, hi = nextT - 1;
  const nt = clamp(Math.round(t), lo, Math.max(lo, hi));
  if (nt === h.t) return false;
  const flushPrev = !!prev && prev.t + prev.d === h.t, flushNext = h.t + h.d === nextT, dur = h.d;
  h.t = nt;
  h.d = flushNext ? nextT - nt : clamp(dur, 1, nextT - nt);
  if (prev) prev.d = flushPrev ? nt - prev.t : clamp(prev.d, 1, nt - prev.t);
  return true;
}
function resizeHit(prog, i, d) {
  const h = prog.hits[i]; if (!h) return false;
  const nd = clamp(Math.round(d), 1, nextHitT(prog, i) - h.t);
  if (nd === h.d) return false;
  h.d = nd; return true;
}
// t konumuna yeni vuruş: 'hit' biçiminde yeni (boş) akor yuvası, 'bar' biçiminde kapsayan yuvanın yeniden vuruşu
function addHit(prog, t) {
  t = Math.round(t);
  if (t < 0 || t >= totalU(prog) || prog.hits.some((h) => h.t === t)) return false;
  const m = meterInfo(prog.meter);
  let idx = prog.hits.findIndex((h) => h.t > t); if (idx < 0) idx = prog.hits.length;
  const prev = prog.hits[idx - 1], next = prog.hits[idx];
  const nh = { id: hitSeq++, t, d: 1, bar: Math.floor(t / m.barU) };
  nh.d = Math.max(1, (next ? next.t : totalU(prog)) - t);
  if (prev) prev.d = Math.min(prev.d, t - prev.t);
  if (prog.change === 'hit' || !prev) {
    const span = prev ? prev.span + 1 : 0;
    nh.span = span;
    for (const h of prog.hits) if (h.span >= span) h.span++;
    prog.chords.splice(span, 0, null); prog.locks.splice(span, 0, false);
  } else nh.span = prev.span;
  prog.hits.splice(idx, 0, nh);
  return true;
}
// vuruşu sil; 'hit' biçiminde yuva da (akoruyla) kalkar, 'bar'da yuvanın son vuruşu silinemez
function removeHit(prog, i) {
  const h = prog.hits[i]; if (!h || prog.hits.length < 2) return false;
  const same = prog.hits.filter((x) => x.span === h.span).length;
  if (same === 1) {
    if (prog.change === 'bar') return false;
    prog.chords.splice(h.span, 1); prog.locks.splice(h.span, 1);
    for (const x of prog.hits) if (x.span > h.span) x.span--;
  }
  const prev = prog.hits[i - 1], flush = !!prev && prev.t + prev.d === h.t;
  prog.hits.splice(i, 1);
  if (prev && flush) prev.d = Math.max(1, nextHitT(prog, i - 1) - prev.t);
  return true;
}
// birimi okunur konuma çevir: ölçü, vuruş, 1/32 artık
function posLabel(prog, t) {
  const m = meterInfo(prog.meter), bar = Math.floor(t / m.barU), o = t - bar * m.barU;
  let b = m.B - 1; for (let i = 0; i < m.B; i++) if (o < m.starts[i] + m.beats[i]) { b = i; break; }
  const into = o - m.starts[b], sub = into === 0 ? '' : ` +${into}/32`;
  return `${bar + 1}.${b + 1}${sub}`;
}
const Rhythm = { METERS, METER_IDS, meterInfo, beatPos, PATTERNS, patternById, buildHits, assignSpans, newProg, relayout, adopt, totalU, secPerU, hitsOfSpan, spanStart, spanEnd, moveHit, resizeHit, addHit, removeHit, posLabel };
if (typeof module !== 'undefined' && module.exports) module.exports = Rhythm;
root.Rec = Object.assign(root.Rec || {}, { rhythm: Rhythm });
})(typeof window !== 'undefined' ? window : globalThis);
