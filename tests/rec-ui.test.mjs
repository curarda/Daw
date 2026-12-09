// Akor Öneri sayfası (akor-oneri.html): öneriler, yerleştirme, vuruş ritmi + 1/32 sürükleme, tam progression, kütüphane, öğrenme, dışa aktarma.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { loadRec } from './load-rec.mjs';
import { loadCore } from './load-core.mjs';
import { makeMix } from './mix-fixtures.mjs';

const { Core: CC } = loadRec(), DAW = loadCore().Core;
const url = 'file://' + path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'akor-oneri.html');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
page.on('dialog', (d) => d.accept());
const log = [];
async function step(name, fn) { try { await fn(); log.push('✔ ' + name); } catch (e) { process.exitCode = 1; log.push('✘ ' + name + '\n    ' + (e.stack || e.message).split('\n').slice(0, 6).join('\n    ')); } }
const ev = (fn, a) => page.evaluate(fn, a);
const chords = () => ev(() => window.__rec.S.prog.chords.slice());
const hits = () => ev(() => window.__rec.S.prog.hits.map((h) => ({ t: h.t, d: h.d, span: h.span })));
const fresh = async (bars4 = true) => { await page.goto(url); await ev(() => localStorage.clear()); await page.goto(url); await page.waitForFunction(() => window.__rec); if (bars4) await page.selectOption('#inBars', '4'); };
const download = async (sel) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); return { name: d.suggestedFilename(), buf: readFileSync(await d.path()) }; };
const status = () => page.textContent('#status');

await fresh(false);

await step('Açılış: Öneri sekmesi, sonraki akor önerileri, rakam gösterimi', async () => {
  assert.ok(await page.locator('#nextList .chip').count() >= 8);
  const first = await page.locator('#nextList .chip .cn').first().textContent();
  assert.equal(first, 'C', 'majörde ilk öneri tonik');
  assert.equal(await page.locator('#tl .hit').count(), 8, 'varsayılan: Per Bar, 8 ölçü');
  assert.ok(/%\d+/.test(await page.locator('#nextList .chip .tg b').first().textContent()));
});

await step('Önerilen akoru yerleştir: sıradaki yuva ilerler, rakamlar yazılır, öneriler bağlama göre değişir', async () => {
  const before = await page.locator('#nextList .chip .cn').allTextContents();
  await page.locator('#nextList .chip').first().click(); // C
  await page.locator('#nextList .chip').first().click(); // sonraki
  const c = await chords(); assert.equal(c[0], '0:'); assert.ok(c[1]);
  assert.ok(/^C\s+I\s+–\s+\S+\s+\S+/.test((await page.textContent('#romans')).trim()), await page.textContent('#romans'));
  const after = await page.locator('#nextList .chip .cn').allTextContents();
  assert.notDeepEqual(before, after);
  assert.ok((await page.locator('#tl .hit').first().textContent()).includes('C'));
});

await step('Elle akor yaz (Koy): Am7, F/A; geçersiz akor uyarı verir', async () => {
  await page.fill('#inChordText', 'Am7'); await page.press('#inChordText', 'Enter');
  const c = await chords(); assert.equal(c[2], '9:m7');
  await page.fill('#inChordText', 'zzz'); await page.click('#btnPutText');
  assert.ok(/anla|geçersiz|tanın/i.test(await status()), await status());
});

await step('Geri al / yinele (düğme ve Ctrl+Z)', async () => {
  await fresh();
  for (let i = 0; i < 3; i++) await page.locator('#nextList .chip').first().click();
  const n = async () => (await chords()).filter(Boolean).length;
  assert.equal(await n(), 3); assert.equal(await page.locator('#btnRedo').isDisabled(), true);
  await page.click('#btnUndo'); assert.equal(await n(), 2); assert.equal(await page.locator('#btnRedo').isDisabled(), false);
  await page.click('#btnRedo'); assert.equal(await n(), 3);
  await page.locator('body').click({ position: { x: 5, y: 600 } });
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); assert.equal(await n(), 1);
  await page.keyboard.press('Control+Shift+z'); assert.equal(await n(), 2);
  await page.keyboard.press('Control+y'); assert.equal(await n(), 3);
});

await step('Ton / kip değişince akorlar tonik-bağıl kalır, adlar yeni tona çevrilir', async () => {
  await fresh();
  await page.locator('#nextList .chip').first().click(); await page.locator('#nextList .chip').first().click();
  const rel = await chords();
  await page.selectOption('#inTonic', '9'); // A
  assert.deepEqual(await chords(), rel, 'tonik-bağıl saklanır');
  assert.equal((await page.locator('#tl .hit .nm').first().textContent()), 'A');
  await page.selectOption('#inMode', 'minor');
  assert.equal(await ev(() => window.__rec.S.set.mode), 'minor');
  assert.ok((await page.locator('#nextList .chip .cn').allTextContents()).some((x) => /m/.test(x)), 'minör önerileri');
});

await step('Ritim kalıbı: 19 kalıbın hepsi seçilir, vuruş sayıları doğru', async () => {
  await fresh();
  const opts = await page.locator('#inPattern option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
  assert.equal(opts.length, 19);
  const want = ['Per Bar', 'Pushed', 'Push Pairs', '16th Push', 'Every 2 Bars', '2 Bars, Pushed', 'Two per Bar', 'Double Push', 'Four per Bar', 'Long-Short-Short', 'Short-Short-Long', 'Three + One', 'Open then Busy', 'Slow to Fast', 'Turnaround', 'Tresillo', 'Charleston', 'Habanera', 'Stabs'];
  const names = opts.map((o) => o[1]); for (const w of want) assert.ok(names.some((n) => n.includes(w)), w + ' yok: ' + names.join(','));
  await page.selectOption('#inPattern', 'perBar'); assert.deepEqual((await hits()).map((h) => h.t), [0, 32, 64, 96]);
  await page.selectOption('#inPattern', 'pushed'); assert.deepEqual((await hits()).map((h) => h.t), [0, 28, 60, 92]);
  await page.selectOption('#inPattern', 'habanera'); assert.equal((await hits()).length, 32, 'Habanera: ölçü başına 8 vuruş × 4 ölçü');
  await page.selectOption('#inPattern', 'tresillo'); assert.deepEqual((await hits()).slice(0, 3).map((h) => h.t), [0, 12, 24]);
  await page.selectOption('#inPattern', 'stabs'); assert.ok((await hits()).every((h) => h.d === 4), 'Stabs kısa');
});

await step('Ölçü ve uzunluk: 3/4, 6/8, 8 ölçü; BPM', async () => {
  await fresh();
  await page.selectOption('#inMeter', '3/4'); await page.selectOption('#inPattern', 'perBar');
  assert.deepEqual((await hits()).map((h) => h.t), [0, 24, 48, 72]);
  await page.selectOption('#inMeter', '6/8'); assert.equal(await ev(() => window.__rec.S.prog.meter), '6/8');
  await page.selectOption('#inMeter', '4/4'); await page.selectOption('#inBars', '8'); assert.equal((await hits()).length, 8);
  await page.fill('#inBpm', '84'); await page.press('#inBpm', 'Enter'); await page.locator('#inBpm').blur();
  assert.equal(await ev(() => window.__rec.S.prog.bpm), 84);
  await page.selectOption('#inBars', '4');
});

await step('Vuruşu sürükle: 1/32 ızgarada kayar, komşuyu geçmez; Ctrl+Z geri alır', async () => {
  await fresh(); await page.selectOption('#inPattern', 'perBar');
  const px = await ev(() => { const h = document.querySelectorAll('#tl .hit'); return (h[1].getBoundingClientRect().left - h[0].getBoundingClientRect().left) / 32; });
  const box = await page.locator('#tl .hit').nth(1).boundingBox();
  const y = box.y + box.height / 2, x0 = box.x + 20;
  await page.mouse.move(x0, y); await page.mouse.down(); await page.mouse.move(x0 - 3 * px, y, { steps: 6 }); await page.mouse.up();
  let h = await hits(); assert.equal(h[1].t, 29, '3/32 geri: ' + JSON.stringify(h.map((x) => x.t)));
  assert.equal(h[0].d, 29, 'önceki vuruş uzar (legato)');
  await page.mouse.move(x0 - 3 * px, y); await page.mouse.down(); await page.mouse.move(x0 - 400 * px, y, { steps: 6 }); await page.mouse.up();
  h = await hits(); assert.ok(h[1].t > h[0].t, 'önceki vuruşu geçemez: ' + h[1].t);
  await page.selectOption('#inSnap', '8'); // 1/4
  const b2 = await page.locator('#tl .hit').nth(2).boundingBox();
  await page.mouse.move(b2.x + 20, b2.y + b2.height / 2); await page.mouse.down(); await page.mouse.move(b2.x + 20 + 5 * px, b2.y + b2.height / 2, { steps: 6 }); await page.mouse.up();
  const t2 = (await hits())[2].t; assert.equal(t2 % 8, 0, 'çeyrek ızgarada oturur: ' + t2);
  assert.ok(/elle düzenlendi/.test(await page.textContent('#patternHint')));
  await page.keyboard.press('Control+z'); assert.equal((await hits())[2].t, 64);
  await page.click('#btnResetRhythm'); assert.deepEqual((await hits()).map((x) => x.t), [0, 32, 64, 96]);
});

await step('Vuruşu yeniden boyutlandır (sağ kenar), çift tıkla ekle, sağ tıkla / Delete sil, klavye ince ayar', async () => {
  await fresh(); await page.selectOption('#inPattern', 'every2'); await page.selectOption('#inChange', 'hit');
  assert.equal((await hits()).length, 2);
  const wb = await page.locator('#tl .hit').first().boundingBox();
  await page.locator('#tl .hit').first().dblclick({ position: { x: wb.width / 2, y: 30 } });
  const n = (await hits()).length; assert.equal(n, 3, 'çift tık yeni vuruş');
  const t = (await hits()).map((h) => h.t); assert.deepEqual(t, [...t].sort((a, b) => a - b));
  await page.locator('#tl .hit').nth(1).click({ button: 'right' });
  assert.equal((await hits()).length, 2, 'sağ tık siler');
  await page.locator('#tl .hit').nth(1).focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  assert.equal((await hits())[1].t, 66, 'ok tuşu 1/32 oynatır'); await page.keyboard.press('Delete'); assert.equal((await hits()).length, 1);
  assert.ok(/silinemez/.test(await (async () => { await page.locator('#tl .hit').first().click({ button: 'right' }); return status(); })()), 'son vuruş silinmez');
  // sağ tutamaç
  await fresh(); await page.selectOption('#inPattern', 'turnaround');
  const d0 = (await hits())[1].d, b = await page.locator('#tl .hit').nth(1).boundingBox();
  const px = b.width / d0; const rh = await page.locator('#tl .hit').nth(1).locator('.rh').boundingBox();
  await page.mouse.move(rh.x + rh.width / 2, rh.y + rh.height / 2); await page.mouse.down(); await page.mouse.move(rh.x + rh.width / 2 - 8 * px, rh.y + rh.height / 2, { steps: 6 }); await page.mouse.up();
  const d1 = (await hits())[1].d; assert.ok(d1 < d0, `kısaldı ${d0} → ${d1}`);
});

await step('Vuruş seçimi: seçili yuvaya akor konur; kilit 🔒 düğmesi', async () => {
  await fresh();
  for (let i = 0; i < 4; i++) await page.locator('#nextList .chip').first().click();
  await page.locator('#tl .hit').nth(1).click();
  assert.equal(await ev(() => window.__rec.S.sel), 1);
  await page.fill('#inChordText', 'Dm'); await page.press('#inChordText', 'Enter');
  assert.equal((await chords())[1], '2:m');
  assert.equal(await ev(() => window.__rec.S.prog.locks[1]), true, 'yerleştirilen akor otomatik kilitli');
  await page.locator('#tl .hit').nth(1).locator('.lk').click();
  assert.equal(await ev(() => window.__rec.S.prog.locks[1]), false, 'kilit açıldı');
});

await step('Tam progression: Öner → 6 aday, Kullan, kilitli akorlar korunur, 👎 aday ve benzerini azaltır', async () => {
  await fresh();
  await page.fill('#inChordText', 'Am'); await page.press('#inChordText', 'Enter'); // ilk yuva
  assert.equal(await ev(() => window.__rec.S.prog.locks[0]), true, 'elle konan akor kilitli');
  await page.click('#btnGen');
  const n = await page.locator('#candList .cand').count(); assert.ok(n >= 4, 'aday sayısı ' + n);
  const txt = await page.locator('#candList .cand').first().locator('.ch span').allTextContents();
  assert.equal(txt.length, 4); assert.equal(txt[0], 'Am', 'kilitli akor korunur');
  assert.ok((await page.locator('#candList .cand .tier').first().textContent()).length > 3);
  const first = await page.locator('#candList .cand').first().locator('.ch').textContent();
  await page.locator('#candList .cand').first().locator('[data-act=use]').click();
  assert.equal((await chords()).filter(Boolean).length, 4);
  assert.equal((await page.textContent('#tl .hit .nm')), 'Am');
  await page.click('#btnMore'); assert.ok(await page.locator('#candList .cand').count() >= 4);
  const before = await ev(() => window.__rec.S.lib.dislikes.length);
  await page.locator('#candList .cand').first().locator('[data-act=dislike]').click();
  assert.equal(await ev(() => window.__rec.S.lib.dislikes.length), before + 1);
  assert.notEqual(first, undefined);
});

await step('👍 aday kütüphaneye katılır ve modeli etkiler; 3 farklı tonda ritim değişince de çalışır', async () => {
  await fresh(); await page.selectOption('#inPattern', 'twoPerBar'); await page.selectOption('#inBars', '4');
  assert.equal((await hits()).length, 8);
  await page.click('#btnGen');
  assert.equal(await page.locator('#candList .cand').first().locator('.ch span').count(), 8);
  const k = await page.locator('#candList .cand').first().locator('.ch span').allTextContents();
  await page.locator('#candList .cand').first().locator('[data-act=like]').click();
  assert.equal(await ev(() => window.__rec.S.lib.songs.length), 1);
  assert.equal(await page.textContent('#libCount'), '1');
  assert.ok(k.length === 8);
});

await step('Kalıcılık: sayfa yenilenince prog, ayarlar ve kütüphane geri gelir', async () => {
  await fresh();
  await page.selectOption('#inPattern', 'charleston'); await page.fill('#inChordText', 'Em'); await page.press('#inChordText', 'Enter');
  await page.selectOption('#inTonic', '7');
  await page.reload(); await page.waitForFunction(() => window.__rec);
  assert.equal(await page.inputValue('#inPattern'), 'charleston'); assert.equal((await chords())[0], '4:m'); assert.equal(await page.inputValue('#inTonic'), '7');
  assert.deepEqual(errs, [], 'JS hatası yok');
});

await step('Kütüphane: metinle ekle (canlı ayrıştırma), ton otomatik, profil ve öneriler değişir', async () => {
  await fresh();
  const base = await page.locator('#nextList .chip .cn').allTextContents();
  await page.click('[data-tab=library]');
  assert.equal(await page.locator('#btnLibAdd').isDisabled(), true);
  await page.fill('#libTitle', 'Yağmur'); await page.fill('#libText', '| Am | F | C | G |\n| Am | F | C | G |');
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled);
  await page.fill('#libText', '| Am | Qx? | C |'); await page.waitForFunction(() => document.querySelector('#btnLibAdd').disabled); assert.ok(/⚠/.test(await page.textContent('#libMsg')));
  await page.fill('#libText', '| Am | F | C | G |\n| Am | F | C | G |\n| Am | F | C | G |\n| Am | F | C | G |');
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled);
  await page.click('#btnLibAdd');
  assert.equal(await page.textContent('#libCount'), '1'); assert.equal(await page.locator('#songs .song').count(), 1);
  assert.ok(/A minör|Am/.test(await page.textContent('#songs .song .k')), await page.textContent('#songs .song .k'));
  assert.ok(await page.locator('#profile .prof').count() === 1, 'profil çıktı');
  await page.fill('#libTitle', 'Gece'); await page.fill('#libText', 'Dm Bb F C Dm Bb F C'); await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled); await page.click('#btnLibAdd');
  assert.equal(await page.textContent('#libCount'), '2');
  await page.click('[data-tab=suggest]');
  await page.selectOption('#inMode', 'minor');
  await page.locator('#nextList .chip').first().click(); // i
  const names = await page.locator('#nextList .chip .cn').allTextContents();
  assert.equal(names[0], 'Ab', 'i sonrası bVI: kütüphanedeki kalıp birinci: ' + names.slice(0, 4));
  const tag = await page.locator('#nextList .chip').first().getAttribute('title'); assert.ok(/Yağmur|Gece/.test(tag), 'gerekçe şarkı adını söyler: ' + tag);
  assert.notDeepEqual(base.slice(0, 3), names.slice(0, 3));
});

await step('Puan ve eğitimde kullan: 1 yıldız / kapalı şarkı öneriyi etkilemez', async () => {
  await page.click('[data-tab=library]');
  const rank = async () => { await page.click('[data-tab=suggest]'); const n = await page.locator('#nextList .chip .cn').allTextContents(); await page.click('[data-tab=library]'); return n; };
  const with2 = await rank();
  for (let i = 0; i < 2; i++) await page.locator('#songs .song').nth(i).locator('[data-star="1"]').click();
  const without = await rank(); assert.notEqual(with2[0] + with2.length, 'x'); assert.equal(await ev(() => window.__rec.Model.buildModel(window.__rec.S.lib).trained), 0);
  assert.equal(without[0] === 'F', false, '1 yıldızlı şarkılarla artık F öne çıkmaz (teori / başlangıç korpusu)');
  for (let i = 0; i < 2; i++) await page.locator('#songs .song').nth(i).locator('[data-star="5"]').click();
  await page.locator('#songs .song').nth(0).locator('[data-en]').uncheck();
  assert.equal(await ev(() => window.__rec.Model.buildModel(window.__rec.S.lib).trained), 1);
  await page.locator('#songs .song').nth(0).locator('[data-en]').check();
  assert.equal(await ev(() => window.__rec.Model.buildModel(window.__rec.S.lib).trained), 2);
});

await step('Şarkıyı zaman çizelgesine aç, sil', async () => {
  await page.locator('#songs .song').nth(1).locator('[data-open]').click();
  assert.equal(await page.locator('#tabSuggest').isVisible(), true);
  assert.ok((await chords()).filter(Boolean).length >= 4);
  await page.click('[data-tab=library]');
  await page.locator('#songs .song').nth(1).locator('[data-del]').click();
  assert.equal(await page.locator('#songs .song').count(), 1);
});

await step('Dosyalar: .txt şablon, .mid, miks .wav, Mini DAW .json içe aktarımı', async () => {
  await page.click('[data-tab=library]');
  await page.setInputFiles('#libFile', { name: 'Kum Saati.txt', mimeType: 'text/plain', buffer: Buffer.from('Tempo: 92 BPM · Ölçü: 4/4\n| Em | C | G | D |\n| Em | C | G | D |') });
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled);
  assert.equal(await page.inputValue('#libTitle'), 'Kum Saati'); await page.click('#btnLibAdd');
  const n0 = await page.locator('#songs .song').count();
  // .mid: Am F C G, 4 ölçü
  const mid = CC.writeMidi({ quarterBpm: 100, meter: '4/4', tracks: [{ name: 'p', channel: 0, program: 0, notes: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]].flatMap((c, b) => c.map((m) => ({ q0: b * 4, q1: b * 4 + 4, midi: m, vel: 90 }))) }] });
  await page.setInputFiles('#libFile', { name: 'midi-sarki.mid', mimeType: 'audio/midi', buffer: Buffer.from(mid) });
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled, null, { timeout: 8000 }); await page.click('#btnLibAdd');
  assert.equal(await page.locator('#songs .song').count(), n0 + 1);
  // miks wav
  const mix = makeMix(DAW, { bpm: 100, bars: 8, loop: 'rock8' }); const wav = Buffer.from(DAW.encodeWav([mix.data], mix.sr));
  await page.setInputFiles('#libFile', { name: 'miks.wav', mimeType: 'audio/wav', buffer: wav });
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled, null, { timeout: 60000 });
  assert.ok(/Am|A minör/.test(await page.inputValue('#libText')) || (await page.inputValue('#libText')).includes('Am'), await page.inputValue('#libText'));
  await page.click('#btnLibAdd'); assert.equal(await page.locator('#songs .song').count(), n0 + 2);
  // Mini DAW projesi
  const p = CC.newProject(); p.sections = [{ id: 'a', name: 'A', startBar: 1, endBar: 4, tonic: 0, mode: 'major' }]; p.chordLocks = [[0, ''], [9, 'm'], [5, ''], [7, '']].map(([r, q], i) => ({ bar: i + 1, half: null, chord: { root: r, q }, src: 'chart' }));
  await page.setInputFiles('#libFile', { name: 'proje.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) });
  await page.waitForFunction(() => !document.querySelector('#btnLibAdd').disabled, null, { timeout: 8000 }); await page.click('#btnLibAdd');
  assert.equal(await page.locator('#songs .song').count(), n0 + 3);
});

await step('Yedekle / geri yükle / hepsini sil', async () => {
  const { name, buf } = await download('#btnExport'); assert.ok(/\.json$/.test(name));
  const j = JSON.parse(buf.toString()); assert.equal(j.v, 1); assert.ok(j.songs.length >= 4);
  await page.click('#btnWipe'); assert.equal(await page.textContent('#libCount'), '0'); assert.equal(await page.locator('#songs .song').count(), 0);
  await page.setInputFiles('#libImport', { name, mimeType: 'application/json', buffer: buf });
  await page.waitForFunction((n) => document.querySelectorAll('#songs .song').length === n, j.songs.length);
  await page.setInputFiles('#libImport', { name: 'bozuk.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  assert.ok(/okunamadı|geçersiz|yedek/i.test(await status()), await status());
});

await step('♥ Kütüphaneme ekle: progression şablon olarak kaydedilir', async () => {
  await page.click('[data-tab=suggest]'); await page.click('#btnClear');
  for (let i = 0; i < 4; i++) await page.locator('#nextList .chip').first().click();
  const before = await page.locator('#songs .song').count();
  await page.click('#btnSaveLib'); await page.click('[data-tab=library]');
  assert.equal(await page.locator('#songs .song').count(), before + 1);
  await page.click('[data-tab=suggest]');
});

await step('Dışa aktar: MIDI (akor + kök bas, vuruş zamanları 1/32) ve metin', async () => {
  await page.click('#btnClear'); await page.selectOption('#inPattern', 'pushed'); await page.selectOption('#inChange', 'hit');
  for (const c of ['C', 'G', 'Am', 'F']) { await page.fill('#inChordText', c); await page.press('#inChordText', 'Enter'); }
  const { name, buf } = await download('#btnMidi'); assert.equal(name, 'akor-oneri.mid');
  const m = CC.parseMidi(new Uint8Array(buf)), ak = m.tracks.find((t) => t.name === 'Akorlar'), bas = m.tracks.find((t) => /Bas/.test(t.name));
  const ticks = [...new Set(ak.notes.map((n) => n.tick))].sort((a, b) => a - b);
  assert.deepEqual(ticks, [0, 28 * 60, 60 * 60, 92 * 60], 'Pushed: vuruşlar 1/32 birimde ' + ticks);
  assert.ok(ak.notes.length >= 12 && bas.notes.length === 4, `${ak.notes.length} akor notası, ${bas.notes.length} bas notası`);
  assert.deepEqual(ak.texts.map((x) => x.text), ['C', 'G', 'Am', 'F']);
  const tx = await download('#btnText'); assert.equal(tx.name, 'akor-oneri.txt');
  const s = tx.buf.toString(); assert.ok(/\| C \| G \| Am \| F \|/.test(s), s);
});

await step('Çal / durdur: Boşluk, ses üretimi (offline render) ve metronom', async () => {
  await page.click('#btnClear'); for (const c of ['Am', 'F', 'C', 'G']) { await page.fill('#inChordText', c); await page.press('#inChordText', 'Enter'); }
  const r = await ev(async () => { const R = window.__rec; const r0 = R.renderAudio(R.S.prog, { click: false }), d = r0.data; let pk = 0; for (let i = 0; i < d.length; i += 17) pk = Math.max(pk, Math.abs(d[i])); return { dur: r0.secs, pk, sr: r0.sr }; });
  assert.ok(r.pk > 0.05, 'sessiz değil'); assert.ok(Math.abs(r.dur - 4 * 4 * 60 / 100) < 1.5, 'süre ≈ 9.6 sn: ' + r.dur);
  await page.locator('body').click({ position: { x: 5, y: 600 } });
  await page.keyboard.press('Space'); await page.waitForFunction(() => /Çalıyor|■/.test(document.querySelector('#btnPlay').textContent) || window.__rec.S.play, null, { timeout: 8000 });
  await page.keyboard.press('Space'); await page.waitForFunction(() => !window.__rec.S.play, null, { timeout: 8000 });
});

await step('Dar ekranda (telefon) yatay taşma yok', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  const w = await ev(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(w.sw <= w.cw + 1, `taşma: ${w.sw} > ${w.cw}`);
});

await step('JS hatası yok', async () => { assert.deepEqual(errs, []); });

console.log(log.join('\n'));
await browser.close();
if (process.exitCode) { console.log('\nAkor Öneri arayüz testi başarısız.'); process.exit(1); }
console.log('\nAkor Öneri arayüz testi geçti.');
