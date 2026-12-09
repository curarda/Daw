// Akor öneri modeli: tonik-bağıl tokenlar, teori önseli, kullanıcı verisinden öğrenme, geri bildirim, tam progression üretimi.
import assert from 'node:assert/strict';
import { loadRec } from './load-rec.mjs';

const { Core: C, Rec } = loadRec(), M = Rec.model;
const steps = [];
function step(name, fn) { try { const info = fn(); steps.push('✔ ' + name + (info ? '\n    ' + info : '')); } catch (e) { process.exitCode = 1; steps.push('✘ ' + name + '\n    ' + (e.stack || e.message)); } }
const song = (title, chart, key, rating = 4) => { const r = M.songFromChart(chart, { title, key, rating }); assert.ok(!r.error, r.error); return r.song; };
const MAJ = (t) => ({ tonic: t, mode: 'major' }), MIN = (t) => ({ tonic: t, mode: 'minor' });
const P = (model, hist, mode, key) => { const l = model.predict(hist, mode); const x = l.find((i) => i.key === key); return x ? x.p : 0; };
const top = (model, hist, mode, n = 3) => M.suggestNext(model, hist, mode, n).map((x) => x.key);
const R = (s) => s.split(' ').map((x) => { const [r, q = ''] = x.split(':'); return `${r}:${q}`; });
const sum = (l) => l.reduce((a, b) => a + b.p, 0);

step('Roman rakamları', () => {
  const rn = (rel, q = '') => M.roman({ rel, q });
  assert.deepEqual([rn(0), rn(2, 'm'), rn(4, 'm'), rn(5), rn(7), rn(9, 'm'), rn(11, 'dim')], ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']);
  assert.deepEqual([rn(10), rn(8), rn(3), rn(5, 'm'), rn(7, '7'), rn(0, 'maj7'), rn(2, 'm7'), rn(11, 'm7b5'), rn(6, 'dim'), rn(7, 'sus4'), rn(1)], ['bVII', 'bVI', 'bIII', 'iv', 'V7', 'Imaj7', 'ii7', 'viiø7', '#iv°', 'Vsus4', 'bII']);
  assert.deepEqual([rn(0, 'm'), rn(8), rn(3), rn(10)], ['i', 'bVI', 'bIII', 'bVII']);
});

step('Şarkı → tokenlar tonik-bağıl: aynı kalıp her tonda aynı dizi', () => {
  const a = song('a', '| Am | F | C | G |', MIN(9)), b = song('b', '| Dm | Bb | F | C |', MIN(2)), c = song('c', '| F#m | D | A | E |', MIN(6));
  const ks = (s) => s.seq.map((t) => M.tokKey(t)).join(' ');
  assert.equal(ks(a), '0:m 8: 3: 10:'); assert.equal(ks(b), ks(a)); assert.equal(ks(c), ks(a));
  const half = M.songFromChart('| Am F | C |', { key: MIN(9) }).song; assert.deepEqual(half.seq.map((t) => t.bars), [0.5, 0.5, 1]);
  const rep = M.songFromChart('| C | C | G |', { key: MAJ(0) }).song; assert.deepEqual(rep.seq.map((t) => [M.tokKey(t), t.bars]), [['0:', 2], ['7:', 1]], 'ardışık aynı akorlar birleşir');
});

step('Kütüphane boşken: teori / genel pop önseli makul', () => {
  const m = M.buildModel({});
  assert.equal(m.trained, 0); assert.ok(m.theoryOnly);
  assert.equal(top(m, [], 'major', 1)[0], '0:', 'majörde ilk akor tonik'); assert.equal(top(m, [], 'minor', 1)[0], '0:m');
  const afterI = top(m, ['0:'], 'major', 4); assert.ok(afterI.includes('5:') && afterI.includes('7:'), 'I sonrası IV ve V ilk 4\'te: ' + afterI);
  assert.equal(top(m, ['0:', '7:7'], 'major', 1)[0], '0:', 'V7 → I');
  assert.ok(top(m, ['0:m'], 'minor', 4).includes('10:'), 'i → bVII ilk 4\'te');
  for (const [h, mode] of [[[], 'major'], [['0:'], 'major'], [['0:m', '8:'], 'minor']]) assert.ok(Math.abs(sum(m.predict(h, mode)) - 1) < 1e-9, 'olasılıklar 1\'e toplanır');
  assert.ok(P(m, ['0:'], 'major', '0:') < 0.03, 'aynı akor üst üste çok düşük olasılık');
});

step('Öğrenme: kütüphanedeki kalıp önerileri kaydırır (farklı tonlardan, tonik-bağıl)', () => {
  const base = M.buildModel({});
  const lib = { songs: [song('A', '| Bm | G | D | A |\n| Bm | G | D | A |', MAJ(2)), song('B', '| Em | C | G | D |\n| Em | C | G | D |', MAJ(7)), song('C', '| Dm | Bb | F | C |\n| Dm | Bb | F | C |', MAJ(5))] };
  const m = M.buildModel(lib); assert.equal(m.trained, 3);
  assert.equal(top(m, ['9:m'], 'major', 1)[0], '5:', 'vi → IV birinci');
  assert.ok(P(m, ['9:m'], 'major', '5:') > P(base, ['9:m'], 'major', '5:') + 0.3, `vi→IV ${P(base, ['9:m'], 'major', '5:').toFixed(2)} → ${P(m, ['9:m'], 'major', '5:').toFixed(2)}`);
  assert.equal(top(m, [], 'major', 1)[0], '9:m', 'açılış vi');
  assert.deepEqual(top(m, ['9:m', '5:', '0:'], 'major', 1), ['7:'], 'üçlü bağlam: vi-IV-I → V');
  // kütüphane dışı bağlamda teoriye geri çekilir
  assert.ok(top(m, ['0:', '7:7'], 'major', 2).includes('0:'));
  assert.ok(Math.abs(sum(m.predict(['9:m'], 'major')) - 1) < 1e-9);
});

step('Puan ağırlığı: 5 yıldız 2 yıldızdan güçlü, 1 yıldız ve kapalı şarkı eğitmez', () => {
  const mk = (rating, enabled = true) => { const s = song('x', '| C | G | Am | Em |\n| C | G | Am | Em |', MAJ(0), rating); s.enabled = enabled; return s; };
  const p = (r, en) => P(M.buildModel({ songs: [mk(r, en)] }), ['0:'], 'major', '7:');
  const empty = P(M.buildModel({}), ['0:'], 'major', '7:');
  assert.ok(p(5) > p(3) && p(3) > p(2), `5★ ${p(5).toFixed(3)} > 3★ ${p(3).toFixed(3)} > 2★ ${p(2).toFixed(3)}`);
  assert.equal(p(1), empty, '1 yıldız hiç eğitmez'); assert.equal(p(5, false), empty, 'kapalı şarkı eğitmez');
  assert.equal(M.buildModel({ songs: [mk(1)] }).trained, 0);
});

step('Olumsuz geri bildirim ve seçimler', () => {
  const lib = { songs: [song('A', '| C | G | Am | F |\n| C | G | Am | F |', MAJ(0))] };
  const base = M.buildModel(lib), dis = M.buildModel({ ...lib, dislikes: [{ seq: R('0: 7: 9:m 5:'), mode: 'major' }, { seq: R('0: 7: 5: 0:'), mode: 'major' }] });
  assert.ok(P(dis, ['0:'], 'major', '7:') < P(base, ['0:'], 'major', '7:') * 0.7, `I→V ${P(base, ['0:'], 'major', '7:').toFixed(2)} → ${P(dis, ['0:'], 'major', '7:').toFixed(2)}`);
  assert.ok(Math.abs(sum(dis.predict(['0:'], 'major')) - 1) < 1e-9);
  const pk = M.buildModel({ picks: Array.from({ length: 6 }, () => ({ ctx: ['0:'], next: '4:m', mode: 'major' })) });
  assert.ok(P(pk, ['0:'], 'major', '4:m') > P(M.buildModel({}), ['0:'], 'major', '4:m') * 1.3, 'seçilen akorun olasılığı artar'); assert.equal(pk.trained, 0);
});

step('Gerekçe: kütüphane şarkısı adıyla, teori ve sürpriz etiketleri', () => {
  const m = M.buildModel({ songs: [song('Yağmur', '| Am | F | C | G |', MIN(9)), song('Gece', '| Dm | Bb | F | C |', MIN(2))] });
  const l = M.suggestNext(m, ['0:m'], 'minor', 12), first = l[0];
  assert.equal(first.key, '8:'); assert.ok(first.reasons.some((r) => r.kind === 'user' && /Yağmur/.test(r.text) && /Gece/.test(r.text)), JSON.stringify(first.reasons));
  const emptyL = M.suggestNext(M.buildModel({}), ['7:'], 'major', 12); assert.ok(emptyL.every((x) => x.reasons.length), 'her öneride en az bir gerekçe'); assert.ok(emptyL.some((x) => x.reasons.some((r) => r.kind === 'theory')));
  assert.ok(emptyL.some((x) => x.reasons.some((r) => r.kind === 'surprise')), 'düşük olasılıklılar sürpriz etiketli');
});

step('Tam progression: uzunluk, kilitli akorlar, tekrar yok, tohumla tekrarlanabilir', () => {
  const m = M.buildModel({});
  for (const n of [2, 4, 8, 12, 16]) { const g = M.generateProgressions(m, { mode: 'major', n, count: 5, adventure: 0.5, seed: n }); assert.ok(g.length >= 3, 'n=' + n); for (const p of g) { assert.equal(p.keys.length, n); p.keys.forEach((k, i) => { if (i) assert.notEqual(k, p.keys[i - 1], 'ardışık aynı akor'); }); } }
  const fixed = [null, '9:m', null, '7:']; const g = M.generateProgressions(m, { mode: 'major', n: 4, count: 6, adventure: 0.9, seed: 1, fixed });
  assert.ok(g.length >= 3); for (const p of g) { assert.equal(p.keys[1], '9:m'); assert.equal(p.keys[3], '7:'); }
  const a = M.generateProgressions(m, { mode: 'minor', n: 8, count: 4, adventure: 0.6, seed: 42 }), b = M.generateProgressions(m, { mode: 'minor', n: 8, count: 4, adventure: 0.6, seed: 42 }), c = M.generateProgressions(m, { mode: 'minor', n: 8, count: 4, adventure: 0.6, seed: 43 });
  assert.deepEqual(a.map((x) => x.keys), b.map((x) => x.keys), 'aynı tohum aynı sonuç'); assert.notDeepEqual(a.map((x) => x.keys), c.map((x) => x.keys), 'başka tohum başka sonuç');
  assert.equal(new Set(a.map((x) => x.keys.join())).size, a.length, 'tekrarsız adaylar');
  const odd = M.generateProgressions(m, { mode: 'major', n: 3, count: 3, seed: 2, fixed: ['1:m7', null, null] }); assert.ok(odd.length && odd.every((p) => p.keys[0] === '1:m7'), 'sözlük dışı kilitli akor da kabul edilir');
});

step('Tam progression: zevke uyar; macera düşükken kütüphane kalıbı, yükselince çeşitlilik', () => {
  const lib = { songs: ['| Em | C | G | D |', '| Am | F | C | G |', '| Bm | G | D | A |'].map((c, i) => song('s' + i, c + '\n' + c, MAJ([7, 0, 2][i]), 5)) };
  const m = M.buildModel(lib);
  const g = M.generateProgressions(m, { mode: 'major', n: 4, count: 4, adventure: 0.05, seed: 7 });
  assert.deepEqual(g[0].keys, R('9:m 5: 0: 7:'), 'en tanıdık: vi–IV–I–V ' + g[0].keys.join(' '));
  assert.equal(g[0].tier, 'Çok tanıdık'); assert.ok(g[0].reasons.some((r) => /s0|s1|s2/.test(r)));
  const hi = M.generateProgressions(m, { mode: 'major', n: 8, count: 6, adventure: 1, seed: 7 }), lo = M.generateProgressions(m, { mode: 'major', n: 8, count: 6, adventure: 0.05, seed: 7 });
  const mean = (l) => l.reduce((a, b) => a + b.mean, 0) / l.length;
  assert.ok(mean(lo) > mean(hi), `ortalama log-olasılık düşük macerada daha yüksek (${mean(lo).toFixed(2)} > ${mean(hi).toFixed(2)})`);
  const uniq = (l) => new Set(l.flatMap((p) => p.keys)).size; assert.ok(uniq(hi) >= uniq(lo), 'yüksek maceranın akor çeşitliliği en az düşük kadar');
});

step('Hız: 16 akorlu progression, büyük kütüphane', () => {
  const songs = Array.from({ length: 60 }, (_, i) => song('s' + i, `| ${['C', 'G', 'Am', 'F', 'Dm', 'Em', 'Bb', 'E7'][(i * 3) % 8]} | ${['F', 'C', 'G', 'Am', 'Em', 'Dm', 'Bb', 'Am'][i % 8]} | G | Am | F | C | Dm | G |\n| C | G | Am | F | C | G | F | C |`, MAJ(0), 3 + (i % 3)));
  const m = M.buildModel({ songs }); const t0 = Date.now(); const g = M.generateProgressions(m, { mode: 'major', n: 16, count: 6, adventure: 0.8, seed: 3 }); const ms = Date.now() - t0;
  assert.ok(g.length >= 4 && ms < 4000, 'süre ' + ms + ' ms'); return `${songs.length} şarkı, 16 akor, ${g.length} aday: ${ms} ms`;
});

step('Profil ve ritim önerisi', () => {
  const m = M.buildModel({ songs: [song('a', '| Am | F | C | G |\n| Am | F | C | G |', MIN(9), 5), song('b', '| Dm | Bb | F | C |', MIN(2), 5)] });
  const p = M.tasteProfile(m); assert.equal(p.trained, 2); assert.ok(p.top.some((t) => t.from === 'i' && t.to === 'bVI'), JSON.stringify(p.top)); assert.equal(p.topStarts[0].name, 'i'); assert.equal(p.avgBarsPerChord, 1);
  assert.equal(M.suggestPattern({ avgBarsPerChord: 1 }), 'perBar'); assert.equal(M.suggestPattern({ avgBarsPerChord: 2 }), 'every2'); assert.equal(M.suggestPattern({ avgBarsPerChord: 0.5 }), 'twoPerBar'); assert.equal(M.suggestPattern({ avgBarsPerChord: 0.25 }), 'fourPerBar'); assert.equal(M.suggestPattern({}), null);
  const half = M.buildModel({ songs: [song('h', '| Am F | C G |\n| Am F | C G |', MIN(9), 5)] }); assert.equal(M.tasteProfile(half).avgBarsPerChord, 0.5);
});

step('Şablon okuma: ton çıkarımı, hatalar, metne geri çevirme', () => {
  const r = M.songFromChart('Tempo: 96 BPM · Ölçü: 4/4\n| Am | F | C | G |\n| Am | F | C | G |', { title: 'x' });
  assert.equal(r.song.tonic, 9); assert.equal(r.song.mode, 'minor'); assert.equal(r.meta.bpm, 96);
  assert.ok(M.songFromChart('| Am | Xyz? | C |').error); assert.ok(M.songFromChart('   ').error);
  const t = M.chartText(r.cells, { header: 'Tempo: 96 BPM · Ölçü: 4/4' }); const back = M.songFromChart(t, { title: 'y' });
  assert.deepEqual(back.song.seq.map((x) => M.tokKey(x)), r.song.seq.map((x) => M.tokKey(x)));
  assert.equal(M.songFromChart('C G Am F', { meter: '4/4' }).song.seq.length, 4, 'çizgisiz yazım: her akor 1 ölçü');
});

console.log(steps.join('\n'));
if (process.exitCode) { console.log('\nModel testleri başarısız.'); process.exit(1); }
console.log('Akor öneri modeli testleri geçti.');
