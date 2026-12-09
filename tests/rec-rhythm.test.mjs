// Akor vuruş ritimleri: yerleşim, akor yuvaları, 1/32 ızgarada taşıma / uzatma / ekleme / silme.
import assert from 'node:assert/strict';
import { loadRec } from './load-rec.mjs';

const { Rec } = loadRec(), R = Rec.rhythm;
const steps = [];
function step(name, fn) { try { const info = fn(); steps.push('✔ ' + name + (info ? '\n    ' + info : '')); } catch (e) { process.exitCode = 1; steps.push('✘ ' + name + '\n    ' + (e.stack || e.message)); } }
const ts = (id, meter = '4/4', bars = 4) => R.buildHits(id, meter, bars).map((h) => h.t);
const mkProg = (patternId, o = {}) => R.newProg({ meter: '4/4', bpm: 100, bars: 4, patternId, ...o });

step('Liste: istenen 19 ritim, adlarıyla ve sırasıyla', () => {
  assert.deepEqual(R.PATTERNS.map((p) => p.name), ['Per Bar', 'Pushed', 'Push Pairs', '16th Push', 'Every 2 Bars', '2 Bars, Pushed', 'Two per Bar', 'Double Push', 'Four per Bar', 'Long-Short-Short', 'Short-Short-Long', 'Three + One', 'Open then Busy', 'Slow to Fast', 'Turnaround', 'Tresillo', 'Charleston', 'Habanera', 'Stabs']);
});

step('Her ritim × her ölçü: sıralı, ızgarada, boşluksuz yuvalar', () => {
  let n = 0;
  for (const meter of R.METER_IDS) for (const p of R.PATTERNS) for (const bars of [1, 2, 3, 4, 8]) {
    const m = R.meterInfo(meter), total = bars * m.barU, hits = R.buildHits(p.id, meter, bars), tag = `${p.name} ${meter} ${bars}`;
    assert.ok(hits.length >= 1, tag); assert.equal(hits[0].t, 0, tag + ' ilk vuruş 0');
    hits.forEach((h, i) => {
      assert.ok(Number.isInteger(h.t) && Number.isInteger(h.d), tag + ' tam sayı birim');
      assert.ok(h.t >= 0 && h.t < total, tag + ' aralık'); assert.ok(h.d >= 1 && h.t + h.d <= total, tag + ' süre');
      if (i) assert.ok(h.t > hits[i - 1].t, tag + ' sıralı'); if (i < hits.length - 1) assert.ok(h.t + h.d <= hits[i + 1].t, tag + ' çakışma');
    });
    for (const change of ['hit', 'bar']) { const hh = R.buildHits(p.id, meter, bars), sp = R.assignSpans(hh, change); assert.deepEqual([...new Set(hh.map((h) => h.span))], Array.from({ length: sp }, (_, i) => i), tag + ' yuvalar ardışık'); n++; }
  }
  return `${n} kombinasyon`;
});

step('4/4 vuruş konumları (1/32 birim)', () => {
  assert.deepEqual(ts('perBar'), [0, 32, 64, 96]);
  assert.deepEqual(ts('pushed'), [0, 28, 60, 92], 'ilk akor öne itilemez (0\'a oturur), diğerleri yarım vuruş önce');
  assert.deepEqual(ts('push16'), [0, 30, 62, 94]);
  assert.deepEqual(ts('every2'), [0, 64]); assert.deepEqual(ts('every2Pushed'), [0, 60]);
  assert.deepEqual(ts('twoPerBar', '4/4', 2), [0, 16, 32, 48]);
  assert.deepEqual(ts('pushPairs', '4/4', 2), [0, 12, 32, 44], 'ölçü başı + 2. yarıya "ve" ile giren akor');
  assert.deepEqual(ts('doublePush', '4/4', 2), [0, 12, 28, 44]);
  assert.equal(ts('fourPerBar').length, 16); assert.deepEqual(ts('fourPerBar', '4/4', 1), [0, 8, 16, 24]);
  assert.deepEqual(ts('lss', '4/4', 1), [0, 16, 24]); assert.deepEqual(R.buildHits('lss', '4/4', 1).map((h) => h.d), [16, 8, 8]);
  assert.deepEqual(ts('ssl', '4/4', 1), [0, 8, 16]); assert.deepEqual(R.buildHits('ssl', '4/4', 1).map((h) => h.d), [8, 8, 16]);
  assert.deepEqual(ts('threeOne', '4/4', 1), [0, 24]);
  assert.deepEqual(ts('openBusy', '4/4', 2), [0, 32, 40, 48, 56]);
  assert.deepEqual(ts('turnaround', '4/4', 4), [0, 32, 64, 96, 112]);
  assert.deepEqual(ts('slowFast', '4/4', 4), [0, 32, 48, 64, 80, 88, 96, 104, 112, 120]);
  assert.deepEqual(ts('tresillo', '4/4', 1), [0, 12, 24]); assert.deepEqual(ts('charleston', '4/4', 1), [0, 12]);
  assert.deepEqual(ts('habanera', '4/4', 1), [0, 6, 8, 12, 16, 22, 24, 28]);
  assert.deepEqual(ts('stabs', '4/4', 1), [0, 12, 20, 28]); assert.deepEqual(R.buildHits('stabs', '4/4', 1).map((h) => h.d), [4, 4, 4, 4], 'stabs kısa (1 sekizlik değil, 1/8\'lik kapı)');
});

step('Döngü kesilmesi: 2 / 4 ölçülük ritim, kısa uzunlukta', () => {
  assert.deepEqual(ts('every2', '4/4', 3), [0, 64]); assert.deepEqual(ts('turnaround', '4/4', 2), [0, 32]); assert.deepEqual(ts('openBusy', '4/4', 1), [0]);
});

step('Diğer ölçüler: 3/4, 6/8, 7/8', () => {
  assert.deepEqual(ts('perBar', '3/4', 2), [0, 24]); assert.deepEqual(ts('fourPerBar', '3/4', 1), [0, 8, 16], 'vuruş sayısı kadar');
  assert.deepEqual(ts('perBar', '6/8', 2), [0, 24]); assert.deepEqual(ts('fourPerBar', '6/8', 1), [0, 12], '6/8: iki noktalı vuruş');
  assert.deepEqual(ts('twoPerBar', '12/8', 1), [0, 24]);
  assert.deepEqual(ts('twoPerBar', '7/8', 1), [0, 16], '7/8 = 2+2+3: ikinci akor 3\'lü gruba girer');
  assert.deepEqual(ts('pushed', '6/8', 2), [0, 18], 'itme: son vuruşun yarısı kadar (12/2 = 6) öne');
  assert.deepEqual(ts('tresillo', '3/4', 1), [0, 12]);
  const m = R.meterInfo('7/8'); assert.equal(m.barU, 28); assert.deepEqual(m.starts, [0, 8, 16]);
  assert.equal(R.meterInfo('xx').id, '4/4');
});

step('Akor yuvaları: "hit" = her vuruş, "bar" = ölçüde bir akor', () => {
  let p = mkProg('tresillo'); assert.equal(p.change, 'bar'); assert.equal(p.chords.length, 4); assert.equal(p.hits.length, 12);
  assert.deepEqual(p.hits.map((h) => h.span), [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  p = mkProg('tresillo', { change: 'hit' }); assert.equal(p.chords.length, 12);
  p = mkProg('pushed'); assert.equal(p.chords.length, 4);
  p = mkProg('pushed', { change: 'bar' }); assert.deepEqual(p.hits.map((h) => h.span), [0, 1, 2, 3], 'itilmiş vuruş kendi ölçüsüne bağlı');
  p = mkProg('every2'); assert.equal(p.chords.length, 2);
  p = mkProg('every2', { change: 'bar' }); assert.equal(p.chords.length, 2, 'boş ölçü yuva açmaz');
});

step('relayout: akorlar yuva sırasıyla korunur, fazlası kırpılır, eksik yuva boş', () => {
  const p = mkProg('perBar'); p.chords = ['0:', '5:', '7:', '9:m']; p.locks = [true, true, false, false];
  p.patternId = 'twoPerBar'; R.relayout(p);
  assert.equal(p.chords.length, 8); assert.deepEqual(p.chords.slice(0, 4), ['0:', '5:', '7:', '9:m']); assert.deepEqual(p.chords.slice(4), [null, null, null, null]); assert.deepEqual(p.locks.slice(0, 3), [true, true, false]);
  p.patternId = 'every2'; R.relayout(p); assert.deepEqual(p.chords, ['0:', '5:']);
});

step('moveHit: 1/32 ızgara, komşular arasında, bitişik (legato) önceki vuruş birlikte uzar', () => {
  const p = mkProg('perBar'); // 0 / 32 / 64 / 96
  assert.ok(R.moveHit(p, 1, 35)); assert.equal(p.hits[1].t, 35); assert.equal(p.hits[0].d, 35, 'önceki vuruş yeni konuma kadar uzadı'); assert.equal(p.hits[1].t + p.hits[1].d, 64, 'bitiş (sonraki vuruş) sabit');
  assert.ok(R.moveHit(p, 1, 20.4)); assert.equal(p.hits[1].t, 20, 'en yakın 1/32'); assert.equal(p.hits[0].d, 20);
  R.moveHit(p, 1, -50); assert.equal(p.hits[1].t, 1, 'önceki vuruşun 1 birim sonrasına kadar'); R.moveHit(p, 1, 500); assert.equal(p.hits[1].t, 63, 'sonrakinin 1 birim öncesine kadar');
  R.moveHit(p, 0, -9); assert.equal(p.hits[0].t, 0, 'ilk vuruş 0\'dan önce olamaz'); R.moveHit(p, 3, 999); assert.equal(p.hits[3].t + p.hits[3].d, 128); assert.equal(p.hits[3].t, 127);
  assert.equal(R.moveHit(p, 3, 127), false, 'aynı yer: değişiklik yok');
  const q = mkProg('stabs', { bars: 1 }); const d0 = q.hits[1].d; R.moveHit(q, 1, 14); assert.equal(q.hits[1].d, d0, 'kısa (stabs) vuruşun süresi korunur'); assert.equal(q.hits[0].d, 4, 'bitişik olmayan önceki vuruş uzamaz');
});

step('resizeHit: sonraki vuruşa kadar, en az 1/32', () => {
  const p = mkProg('perBar'); assert.ok(R.resizeHit(p, 0, 10)); assert.equal(p.hits[0].d, 10); R.resizeHit(p, 0, 999); assert.equal(p.hits[0].d, 32); R.resizeHit(p, 0, -4); assert.equal(p.hits[0].d, 1); assert.equal(R.resizeHit(p, 0, 1), false);
});

step('addHit / removeHit: "hit"te yeni yuva (akorlar kayar), "bar"da yeniden vuruş', () => {
  const p = mkProg('perBar'); p.chords = ['0:', '5:', '7:', '9:m']; p.locks = [true, true, true, true];
  assert.ok(R.addHit(p, 40)); assert.equal(p.chords.length, 5); assert.deepEqual(p.chords, ['0:', '5:', null, '7:', '9:m']); assert.deepEqual(p.hits.map((h) => h.span), [0, 1, 2, 3, 4]);
  assert.equal(p.hits[1].d, 8, 'önceki vuruş yeni vuruşta biter'); assert.equal(p.hits[2].t, 40); assert.equal(p.hits[2].d, 24);
  assert.equal(R.addHit(p, 40), false, 'aynı konumda ikinci vuruş yok'); assert.equal(R.addHit(p, -1), false); assert.equal(R.addHit(p, 128), false);
  assert.ok(R.removeHit(p, 2)); assert.deepEqual(p.chords, ['0:', '5:', '7:', '9:m']); assert.equal(p.hits[1].d, 32, 'bitişik önceki vuruş geri uzar');
  const b = mkProg('charleston'); b.chords = ['0:', '5:', '7:', '9:m'];
  assert.ok(R.addHit(b, 20)); assert.equal(b.chords.length, 4, 'bar biçimi: yuva sayısı değişmez'); assert.equal(b.hits[b.hits.findIndex((h) => h.t === 20)].span, 0);
  assert.ok(R.removeHit(b, 1)); assert.equal(b.chords.length, 4, 'bar biçiminde yuvanın yedek vuruşu silinir, yuva kalır');
  const pb = mkProg('perBar', { change: 'bar' }); assert.equal(R.removeHit(pb, 1), false, 'yuvanın tek vuruşu bar biçiminde silinemez'); assert.equal(pb.chords.length, 4);
  const one = mkProg('perBar', { bars: 1 }); assert.equal(R.removeHit(one, 0), false, 'son vuruş silinemez');
});

step('Konum etiketi, süre ve BPM birimi', () => {
  const p = mkProg('perBar'); assert.equal(R.posLabel(p, 0), '1.1'); assert.equal(R.posLabel(p, 12), '1.2 +4/32'); assert.equal(R.posLabel(p, 32 + 24), '2.4'); assert.equal(R.posLabel(p, 31), '1.4 +7/32');
  assert.ok(Math.abs(R.secPerU(p) - 60 / (100 * 8)) < 1e-12); assert.equal(R.totalU(p), 128);
  const c = mkProg('perBar', { meter: '6/8', bpm: 60 }); assert.ok(Math.abs(R.secPerU(c) - 60 / (60 * 12)) < 1e-12, '6/8: BPM noktalı 4\'lük');
});

console.log(steps.join('\n'));
if (process.exitCode) { console.log('\nRitim testleri başarısız.'); process.exit(1); }
console.log('Ritim testleri geçti.');
