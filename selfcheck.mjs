// 自检：node selfcheck.mjs   （无依赖；从 index.html 抽出 <script id="core"> 与单词数据块测试）
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { speeches as zxSpeeches } from './tools/zx-voice/list.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const coreSrc = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const vocab = html.match(/<script type="text\/plain" id="vocab">\n([\s\S]*?)<\/script>/)[1];
const Core = new Function(coreSrc + '\nreturn Core;')();

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };

// ---- 数据块与源文件一致 ----
const src = ['vocab-L1-25.md','vocab-L26-50.md'].map(f => fs.readFileSync(path.join(dir,f),'utf8').trim()).join('\n\n');
t('embedded vocab block matches both volumes (verbatim)', () => assert.equal(vocab.trim(), src.trim()));

// ---- 解析 ----
const { words, skipped } = Core.parseVocab(vocab);
t('word recordings have both voices and valid vocabulary IDs across all lessons', () => {
  const clips = JSON.parse(html.match(/const wordClips = (\{[\s\S]*?\}); \/\/ end clips/)[1]);
  const ids = new Set(words.map(w => w.id));
  const lessons = new Set();
  for (const [id, stem] of Object.entries(clips)) {
    assert(ids.has(id), id);
    lessons.add(id.split('|')[0]);
    assert.match(stem, /^[a-f0-9]{10}$/);
    for (const g of ['m','w']) {
      assert(fs.statSync(path.join(dir, 'audio/words', stem + '-' + g + '.mp3')).size > 500, id);
    }
  }
  assert.equal(lessons.size, 50);
  assert.equal(Object.keys(clips).length, words.length);
  const generated = JSON.parse(html.match(/const syntheticWords = new Set\((\[.*?\])\);/)[1]);
  assert.equal(new Set(generated).size, generated.length);
  for (const id of generated) assert.ok(clips[id], id);
});
const per = {};
for (const w of words) per[w.lesson] = (per[w.lesson] || 0) + 1;
// 期望值 = 源文件中每个「## 第N课」下含「：」的非空行数（独立计数，不经过解析器）
const expect = {};
let cur = 0;
for (const line of src.split(/\r?\n/)) {
  const h = line.match(/^## 第(\d+)课/);
  if (h) { cur = +h[1]; continue; }
  if (line.startsWith('#')) { cur = 0; continue; }
  if (cur && line.includes('：')) expect[cur] = (expect[cur] || 0) + 1;
}
console.log('\nParsed per lesson: ' + Object.entries(per).map(([l, c]) => 'L' + l + '=' + c).join(' '));
console.log('Total parsed: ' + words.length + '   skipped lines: ' + skipped.length);
skipped.forEach(s => console.log('  SKIPPED: ' + s));
const nonKana = words.filter(w => !w.kanaReading);
console.log('Entries whose reading is not pure kana (no reading given in data): ' + nonKana.length);
nonKana.forEach(w => console.log('  L' + w.lesson + ' ' + w.raw));
console.log('');

t('50 lessons, counts match independent line count', () => {
  assert.deepEqual(Object.keys(per).map(Number), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.deepEqual(per, expect);
  assert.equal(skipped.length, 0);
});
t('ids unique', () => assert.equal(new Set(words.map(w => w.id)).size, words.length));
t('置信度说明 section not parsed', () => assert.ok(!words.some(w => /置信度|第1~9课|高置信度/.test(w.raw))));

const find = (lesson, raw) => { const w = words.find(x => x.lesson === lesson && x.raw === raw); assert.ok(w, 'missing ' + raw); return w; };
t('kanji + reading', () => { const w = find(1, '私（わたし）：我'); assert.equal(w.base, '私'); assert.equal(w.reading, 'わたし'); assert.equal(w.meaning, '我'); assert.equal(w.id, '1|私|わたし'); });
t('pure kana, no reading -> reading = word', () => {
  assert.equal(find(1, 'あなた：你').reading, 'あなた');
  const e = find(1, 'エンジニア：工程师'); assert.equal(e.reading, 'エンジニア'); assert.deepEqual(e.notes, []);
});
t('〜さん', () => { const w = find(1, '〜さん：〜先生/女士'); assert.equal(w.reading, '〜さん'); assert.deepEqual(w.alts, ['さん']); assert.equal(w.speech, 'さん'); });
t('もし（〜たら） -> note, not reading', () => { const w = find(25, 'もし（〜たら）：如果〜'); assert.equal(w.base, 'もし'); assert.equal(w.reading, 'もし'); assert.deepEqual(w.notes, ['〜たら']); assert.equal(w.display, 'もし（〜たら）'); });
t('静か（しずか）（な） -> reading + note', () => { const w = find(8, '静か（しずか）（な）：安静'); assert.equal(w.reading, 'しずか'); assert.deepEqual(w.notes, ['な']); });
t('ハンサム（な） / かけます（でんわを〜） -> notes', () => {
  assert.deepEqual(find(8, 'ハンサム（な）：英俊').notes, ['な']);
  const k = find(7, 'かけます（でんわを〜）：打（电话）'); assert.equal(k.reading, 'かけます'); assert.deepEqual(k.notes, ['でんわを〜']);
});
t('出ます（でます）（おつりが） -> first kana paren is reading', () => { const w = find(23, '出ます（でます）（おつりが）：出来、找（零钱）'); assert.equal(w.reading, 'でます'); assert.deepEqual(w.notes, ['おつりが']); });
t('休みます（やすみます）（会社を） distinct id from 休みます', () => { const w = find(11, '休みます（やすみます）（会社を）：请假'); assert.equal(w.display, '休みます（会社を）'); });
t('alternatives with ／', () => {
  assert.deepEqual(find(4, '〜分（〜ふん／〜ぷん）：〜分').alts, ['ふん', 'ぷん']);
  assert.deepEqual(find(8, 'いい／よい：好').alts, ['いい', 'よい']);
});
t('Latin/digit base with reading', () => { assert.equal(find(6, 'CD（シーディー）：CD').reading, 'シーディー'); assert.equal(find(5, '1日（ついたち）：1号').reading, 'ついたち'); });
t('meaning containing parens kept whole', () => assert.equal(find(4, '半（はん）：半（点）').meaning, '半（点）'));
t('synthetic edge lines', () => {
  const r = Core.parseVocab('# t\nfoo：bar\n## 第3课\n本（ほん）：书\n\n没有冒号的行\n：缺写法\n---\n## 置信度说明\n- **第1~9课**：高置信度\n');
  assert.equal(r.words.length, 1);
  assert.deepEqual(r.skipped, ['没有冒号的行', '：缺写法']);
  const d = Core.parseVocab('## 第1课\nどうも：谢谢\nどうも：谢谢\n');
  assert.deepEqual(d.words.map(w => w.id), ['1|どうも|どうも', '1|どうも|どうも|2']);
});

// ---- 假名比对 ----
t('normKana: spaces, full/half width, 〜, punctuation', () => {
  const w = find(1, '私（わたし）：我');
  assert.ok(Core.checkSpelling(' わ た し ', w));
  assert.ok(Core.checkSpelling('わ　たし', w)); // 全角空格
  assert.ok(!Core.checkSpelling('わたい', w));
  assert.ok(!Core.checkSpelling('   ', w));
  assert.ok(Core.checkSpelling('ｴﾝｼﾞﾆｱ', find(1, 'エンジニア：工程师'))); // 半角片假名
  assert.ok(Core.checkSpelling('ｼｰﾃﾞｨｰ', find(6, 'CD（シーディー）：CD'))); // 半角浊点合成
  assert.ok(Core.checkSpelling('ぷん', find(4, '〜分（〜ふん／〜ぷん）：〜分')));
  assert.ok(Core.checkSpelling('〜さん', find(1, '〜さん：〜先生/女士')));
  assert.ok(Core.checkSpelling('あれ?', find(14, 'あれ？：咦？')));
  assert.equal(Core.normKana('ＡＢｃ　１２'), 'ABc12');
  // 读音平片混写，用户打另一种也算对（normKana 把片假名折成平假名）；id 不变
  const station = words.find(x => x.raw === '宇宙ステーション（うちゅうすてーしょん）：空间站'), eraser = find(7, '消しゴム（けしゴム）：橡皮');
  for (const v of ['うちゅうステーション', 'うちゅうすてーしょん']) assert.ok(Core.checkSpelling(v, station), v);
  for (const v of ['けしごむ', 'けしゴム', 'ケシゴム']) assert.ok(Core.checkSpelling(v, eraser), v);
  assert.equal(eraser.id, '7|消しゴム|けしゴム');
});

// ---- Leitner ----
t('grade: promote 1→5 with 1/3/7/14/30-day intervals, cap at 5', () => {
  assert.deepEqual(Core.INTERVALS.slice(1), [1, 3, 7, 14, 30]);
  let s = Core.grade(undefined, true, 100);
  assert.deepEqual([s.box, s.due], [2, 103]);
  s = Core.grade(s, true, 103); assert.deepEqual([s.box, s.due], [3, 110]);
  s = Core.grade(s, true, 110); assert.deepEqual([s.box, s.due], [4, 124]);
  s = Core.grade(s, true, 124); assert.deepEqual([s.box, s.due], [5, 154]);
  s = Core.grade(s, true, 154); assert.deepEqual([s.box, s.due], [5, 184]);
  assert.deepEqual([s.ok, s.ng], [5, 0]);
});
t('grade: wrong → box 1, due tomorrow, counts', () => {
  const s = Core.grade({ box: 4, due: 50, ok: 3, ng: 0, lastOk: true }, false, 50);
  assert.deepEqual([s.box, s.due, s.ok, s.ng, s.lastOk], [1, 51, 3, 1, false]);
  const f = Core.grade(undefined, false, 10); assert.deepEqual([f.box, f.due], [1, 11]);
});
t('isDue / dayNum', () => {
  assert.ok(Core.isDue({ due: 5 }, 5)); assert.ok(Core.isDue({ due: 4 }, 5)); assert.ok(!Core.isDue({ due: 6 }, 5)); assert.ok(!Core.isDue(undefined, 5));
  assert.equal(Core.dayNum(new Date(2026, 0, 2, 23, 59)) - Core.dayNum(new Date(2026, 0, 1, 0, 1)), 1);
  assert.equal(Core.dayStr(Core.dayNum(new Date(2026, 11, 14, 15, 0))), '2026-12-14');
});
t('applyAnswer: separate skills, zhja and hear open day after first jazh correct; level = lowest skill; mastered = all three at 5', () => {
  const st = Core.blankState(), w = words[0];
  Core.applyAnswer(st, w, 'jazh', false, 200);
  assert.equal(st.cards[w.id].zhja, undefined);
  Core.applyAnswer(st, w, 'jazh', true, 201);
  assert.deepEqual([st.cards[w.id].jazh.box, st.cards[w.id].zhja.box, st.cards[w.id].zhja.due], [2, 1, 202]);
  assert.deepEqual([st.cards[w.id].hear.box, st.cards[w.id].hear.due, st.cards[w.id].hear.t], [1, 202, 0]);
  assert.equal(Core.level(st.cards[w.id]), 1, 'lowest skill');
  assert.equal(Core.level(undefined), 0); assert.equal(Core.level({ zhja: { box: 3 } }), 0, 'not started until jazh');
  assert.equal(Core.level({ jazh: { box: 4 } }), 1, 'skills not opened yet count as level 1');
  assert.deepEqual(st.newLog, { day: 200, ids: [w.id] }); // 只在第一次接触时计为新词
  const c = st.cards[w.id];
  for (let d = 0; d < 4; d++) Core.applyAnswer(st, w, 'zhja', true, 300 + d);
  assert.equal(c.zhja.box, 5); assert.equal(c.jazh.box, 2); // 各技能互不影响
  assert.ok(!Core.isMastered(c), 'zhja alone is not mastery');
  for (let d = 0; d < 3; d++) Core.applyAnswer(st, w, 'jazh', true, 310 + d);
  for (let d = 0; d < 4; d++) Core.applyAnswer(st, w, 'hear', true, 320 + d);
  assert.equal(Core.level(c), 5); assert.ok(Core.isMastered(c));
  Core.applyAnswer(st, w, 'hear', false, 400); assert.ok(!Core.isMastered(c)); assert.equal(Core.level(c), 1);
  const five = { box: 5, lastOk: true };
  assert.ok(!Core.isMastered({ jazh: five, zhja: { box: 4, lastOk: true }, hear: five }));
  assert.ok(Core.isMastered({ jazh: five, zhja: five, hear: five }));
});

// ---- 解锁 ----
t('unlock: L1 only at start; L2 at ≥80% of L1 jazh box≥2 (same day); sticky highWater (also set by 提前学)', () => {
  assert.deepEqual(Core.unlockedLessons(words, {}, 0), [1]);
  const l1 = words.filter(w => w.lesson === 1), need = Math.ceil(l1.length * 0.8);
  const cards = {};
  l1.slice(0, need - 1).forEach(w => { cards[w.id] = { jazh: { box: 2, due: 0 } }; });
  assert.deepEqual(Core.unlockedLessons(words, cards, 0), [1], (need - 1) + '/' + l1.length + ' should stay locked');
  cards[l1[need - 1].id] = { jazh: { box: 1, due: 0 } };
  assert.deepEqual(Core.unlockedLessons(words, cards, 0), [1], 'box 1 does not count');
  cards[l1[need - 1].id].jazh.box = 3;
  assert.deepEqual(Core.unlockedLessons(words, cards, 0), [1, 2], need + '/' + l1.length + ' unlocks L2');
  assert.deepEqual(Core.unlockedLessons(words, {}, 3), [1, 2, 3], 'highWater keeps unlocked');
  assert.deepEqual(Core.unlockedLessons(words, {}, 3).length, 3);
});

// ---- 每日新词上限 ----
t('new-word daily goal 20/day, resets next day, only unlocked lessons', () => {
  assert.equal(Core.NEW_PER_DAY, 20);
  let p = Core.pickNew(words, {}, [1], { day: 0, ids: [] }, 500);
  assert.equal(p.length, 20); assert.ok(p.every(w => w.lesson === 1));
  const st = Core.blankState();
  p.slice(0, 5).forEach(w => Core.applyAnswer(st, w, 'jazh', true, 500));
  assert.equal(Core.newUsed(st.newLog, 500), 5);
  assert.equal(Core.pickNew(words, st.cards, [1], st.newLog, 500).length, 15);
  assert.equal(Core.pickNew(words, st.cards, [1], st.newLog, 501).length, 20);
  assert.ok(!Core.pickNew(words, st.cards, [1], st.newLog, 501).some(w => st.cards[w.id]));
  // 一课只剩少量新词时不跨入未解锁课
  const all1 = {}; words.filter(w => w.lesson === 1).slice(3).forEach(w => { all1[w.id] = { jazh: { box: 1, due: 999 } }; });
  assert.equal(Core.pickNew(words, all1, [1], null, 500).length, 3);
});
t('taskDone: due reviewed + new quota used', () => {
  const st = Core.blankState();
  assert.ok(!Core.taskDone(words, st, 600));
  words.filter(w => w.lesson === 1).slice(0, 20).forEach(w => Core.applyAnswer(st, w, 'jazh', true, 600));
  assert.ok(Core.taskDone(words, st, 600));
  // 目标达到后可以继续：每次再学 10 个，直到这一课的新词用完；不跨入未解锁的课
  assert.equal(Core.pickNew(words, st.cards, [1], st.newLog, 600).length, 0);
  let more = Core.pickMore(words, st.cards, [1], st.newLog, 600);
  assert.equal(more.length, 10); assert.ok(more.every(w => w.lesson === 1 && !st.cards[w.id]));
  for (let k = 0; k < 5; k++) { more.forEach(w => Core.applyAnswer(st, w, 'jazh', true, 600)); more = Core.pickMore(words, st.cards, [1], st.newLog, 600); }
  assert.equal(Core.newUsed(st.newLog, 600), words.filter(w => w.lesson === 1).length, 'can learn the whole lesson in one day');
  assert.equal(more.length, 0);
  assert.ok(!Core.taskDone(words, st, 601), 'zhja due next day');
  assert.deepEqual([...new Set(Core.dueCards(words, st.cards, 601).map(d => d.dir))].sort(), ['hear', 'zhja'], 'listening is in the daily queue');
});
t('dueCards: old records with zhja but no hear get listening opened (jazh alone does not); todayQueue counts answered + due + new', () => {
  const l1 = words.filter(w => w.lesson === 1), st = Core.blankState(), day = 700, now = Date.UTC(2026, 0, 1, 4);
  const d0 = Core.dayNum(new Date(now));
  st.cards[l1[0].id] = { jazh: { box: 1, due: d0 + 5, t: 1 } };
  assert.deepEqual(Core.dueCards(words, st.cards, d0), [], 'never answered 认读 right: no 说写, so no 听音 either (check c.zhja, not c.jazh)');
  st.cards[l1[0].id] = { jazh: { box: 2, due: d0 + 5, t: 1 }, zhja: { box: 1, due: d0 + 5, t: 0 } };
  assert.deepEqual(Core.dueCards(words, st.cards, d0).map(d => d.dir), ['hear']);
  let q = Core.todayQueue(words, st, d0, [1]);
  assert.deepEqual([q.done, q.due, q.fresh, q.total, q.pct], [0, 1, 20, 21, 0]);
  Core.applyAnswer(st, l1[0], 'hear', true, d0, now);
  Core.applyAnswer(st, l1[1], 'jazh', true, d0, now);
  q = Core.todayQueue(words, st, d0, [1]);
  assert.deepEqual([q.done, q.due, q.fresh, q.used, q.total], [2, 0, 19, 1, 21]);
  assert.equal(Core.todayQueue(words, Core.blankState(), day, []).pct, 100, 'nothing to do = 100%');
});
t('sanitizeState rejects junk, keeps valid', () => {
  assert.throws(() => Core.sanitizeState({}));
  const s = Core.sanitizeState({ cards: { a: { jazh: { box: 3, due: 10, ok: 2, ng: 1, lastOk: true } }, b: { jazh: { box: 9, due: 1 } }, c: null }, newLog: { day: 5, ids: ['a', 3] }, highWater: 2 });
  assert.deepEqual(Object.keys(s.cards), ['a']);
  assert.deepEqual(s.newLog, { day: 5, ids: ['a'] });
  assert.equal(s.highWater, 2);
});

// ================= 假名模块（research-kana-module.md §5.9） =================
const kanaSrc = html.match(/<script id="kana-core">([\s\S]*?)<\/script>/)[1];
const K = new Function('Core', kanaSrc + '\nreturn KanaCore;')(Core);
const kid = id => { const it = K.BY_ID.get(id); assert.ok(it, 'missing ' + id); return it; };
const count = (script, kind) => K.ITEMS.filter(i => i.script === script && i.kind === kind).length;
// 测试用：把一组的假名认读设到指定级别
const setRead = (cards, g, nReady, box = 2) => K.GROUPS[g].items.forEach((it, i) => { cards[it.id] = { read: { box: i < nReady ? box : 1, due: 0, ok: 0, ng: 0, lastOk: null } }; });
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647; // 可复现的伪随机
console.log('\nKana: ' + K.ITEMS.length + ' items in ' + K.GROUPS.length + ' groups');

t('kana counts: seion 46 / daku 25 / yoon 33 per script, katakana ext 6, 214 total, ids unique', () => {
  for (const s of ['h', 'k']) assert.deepEqual([count(s, 'seion'), count(s, 'daku'), count(s, 'yoon')], [46, 25, 33], s);
  assert.equal(count('k', 'ext'), 6); assert.equal(count('h', 'ext'), 0);
  assert.equal(K.ITEMS.length, 214);
  assert.equal(new Set(K.ITEMS.map(i => i.id)).size, 214);
  assert.deepEqual(K.ITEMS.filter(i => i.kind === 'ext').map(i => i.kana), ['ファ', 'フィ', 'フェ', 'フォ', 'ティ', 'ディ']);
});
t('katakana derived from hiragana (+0x60) equals expected strings', () => {
  const k = kind => K.ITEMS.filter(i => i.script === 'k' && i.kind === kind).map(i => i.kana).join('');
  assert.equal(k('seion'), 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン');
  assert.equal(k('daku'), 'ガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポ');
  assert.equal(k('yoon'), 'キャキュキョギャギュギョシャシュショジャジュジョチャチュチョニャニュニョヒャヒュヒョビャビュビョピャピュピョミャミュミョリャリュリョ');
  assert.equal(K.toKata('かをんゃ'), 'カヲンャ');
  for (const it of K.ITEMS.filter(i => i.script === 'h')) assert.equal(K.counterpart(it).kana, K.toKata(it.kana));
});
t('Hepburn romaji (を=o, ぢ/づ=ji/zu) and origins', () => {
  const ro = s => [...s].map(c => kid('h:' + c).romaji).join(' ');
  assert.equal(ro('しちつふじぢずづをん'), 'shi chi tsu fu ji ji zu zu o n');
  assert.deepEqual(['h:しゃ', 'h:ちょ', 'h:じゅ', 'k:ティ', 'k:ファ'].map(i => kid(i).romaji), ['sha', 'cho', 'ju', 'ti', 'fa']);
  assert.equal(K.ITEMS.filter(i => i.kind === 'seion' && i.origin).length, 46 + 45); // ン 无字源
  assert.equal(kid('h:あ').origin, '安'); assert.equal(kid('k:カ').origin, '加'); assert.equal(kid('h:お').originSimp, '于');
  assert.deepEqual(K.ITEMS.filter(i => i.disputed).map(i => i.kana), ['つ', 'キ', 'ケ', 'ツ', 'ト', 'ユ', 'ワ']);
  assert.equal(kid('k:ン').origin, null);
});
t('group order and count (41 = 10+5+5 per script + ext 1; yoon 6/6/6/9/6)', () => {
  assert.equal(K.GROUPS.length, 41);
  const seq = K.GROUPS.map(g => g.script + ':' + g.kind);
  const run = (s, kind, n) => Array(n).fill(s + ':' + kind);
  assert.deepEqual(seq, [].concat(run('h', 'seion', 10), run('h', 'daku', 5), run('h', 'yoon', 5), run('k', 'seion', 10), run('k', 'daku', 5), run('k', 'yoon', 5), run('k', 'ext', 1)));
  assert.deepEqual(K.GROUPS.slice(0, 10).map(g => g.label), ['あ行', 'か行', 'さ行', 'た行', 'な行', 'は行', 'ま行', 'や行', 'ら行', 'わ行']);
  assert.deepEqual(K.GROUPS[9].items.map(i => i.kana), ['わ', 'を', 'ん']);
  assert.deepEqual(K.GROUPS.slice(15, 20).map(g => g.items.length), [6, 6, 6, 9, 6]);
  assert.deepEqual(K.GROUPS[18].items.map(i => i.kana).join(''), 'ひゃひゅひょびゃびゅびょぴゃぴゅぴょ');
  assert.equal(K.GROUPS.reduce((a, g) => a + g.items.length, 0), 214);
  assert.ok(K.ITEMS.every(i => K.GROUPS[i.group].items.includes(i)));
  assert.deepEqual(K.RULE_AFTER, { h: 19, k: 39 });
});
t('unlock: group 0 only at start; ≥80% read box≥2 (5→4, 3→3, 6→5, 9→8); box 1 not counted; highWater sticky (also set by 提前学)', () => {
  assert.deepEqual(K.unlockedGroups({}, 0), [0]);
  for (const [g, need] of [[0, 4], [7, 3], [15, 5], [18, 8]]) {
    assert.equal(K.groupStats(g, {}).need, need);
    const cards = {};
    setRead(cards, g, need - 1); assert.ok(!K.groupReady(g, cards), g + ': ' + (need - 1) + ' not enough');
    setRead(cards, g, need); assert.ok(K.groupReady(g, cards), g + ': ' + need + ' enough');
  }
  const cards = {}; setRead(cards, 0, 5, 1); assert.deepEqual(K.unlockedGroups(cards, 0), [0], 'box 1 does not count');
  setRead(cards, 0, 4); assert.deepEqual(K.unlockedGroups(cards, 0), [0, 1]);
  assert.deepEqual(K.unlockedGroups({}, 3), [0, 1, 2, 3], 'highWater keeps unlocked');
  assert.equal(K.sanitize({ cards: {}, highWater: 3 }).highWater, 3);
});
t('new groups: goal 3 per day (then 1 more at a time), resets next day, a started group continues without using the quota', () => {
  assert.equal(K.GROUPS_PER_DAY, 3);
  const st = K.blankState(), day = 700;
  const learn = g => K.GROUPS[g].items.forEach(it => K.apply(st, it, 'read', true, day));
  for (let i = 0; i < 3; i++) {
    const ng = K.pickNewGroups(st.cards, K.unlockedGroups(st.cards, st.highWater), st.groupLog, day);
    assert.deepEqual(ng, [i]); learn(ng[0]);
  }
  assert.equal(K.newGroupsUsed(st.groupLog, day), 3);
  assert.deepEqual(K.unlockedGroups(st.cards, 0), [0, 1, 2, 3], 'group 3 is unlocked …');
  assert.deepEqual(K.pickNewGroups(st.cards, [0, 1, 2, 3], st.groupLog, day), [], '… but the daily cap is used up');
  assert.deepEqual(K.pickNewGroups(st.cards, [0, 1, 2, 3], st.groupLog, day + 1), [3]);
  assert.deepEqual(K.pickMoreGroups(st.cards, [0, 1, 2, 3], st.groupLog, day), [3], 'goal is soft: one more group after the goal');
  // 第二天学了一半的组，第三天继续时不占额度
  K.apply(st, K.GROUPS[3].items[0], 'read', true, day + 1);
  assert.equal(K.newGroupsUsed(st.groupLog, day + 1), 1);
  K.apply(st, K.GROUPS[3].items[1], 'read', false, day + 2);
  assert.equal(K.newGroupsUsed(st.groupLog, day + 2), 0, 'continuing a started group is free');
  assert.deepEqual(K.pickNewGroups(st.cards, [0, 1, 2, 3, 4, 5, 6], st.groupLog, day + 2), [3, 4, 5, 6]);
});
t('kana directions: listen opens the day after first correct read; independent; mastered = both at box 5 + last ok', () => {
  const st = K.blankState(), it = kid('h:か');
  K.apply(st, it, 'read', false, 800); assert.equal(st.cards[it.id].listen, undefined);
  K.apply(st, it, 'read', true, 801);
  assert.deepEqual([st.cards[it.id].read.box, st.cards[it.id].listen.box, st.cards[it.id].listen.due], [2, 1, 802]);
  assert.equal(K.dueCards(st.cards, 801).length, 0); assert.deepEqual(K.dueCards(st.cards, 802).map(d => d.dir), ['listen']);
  for (let d = 0; d < 4; d++) K.apply(st, it, 'listen', true, 900 + d);
  const c = st.cards[it.id];
  assert.equal(c.listen.box, 5); assert.equal(c.read.box, 2); assert.ok(!K.isMastered(c), 'read still at 2'); assert.equal(K.level(c), 2);
  for (let d = 0; d < 3; d++) K.apply(st, it, 'read', true, 910 + d);
  assert.ok(K.isMastered(c)); assert.equal(K.level(c), 5);
  K.apply(st, it, 'listen', false, 950); assert.ok(!K.isMastered(c)); assert.equal(K.level(c), 1);
  assert.ok(!K.isMastered({ read: { box: 5 }, listen: { box: 4, lastOk: true } }));
  assert.equal(K.level(undefined), 0);
});
t('distractors: 3, no target, same script, unlocked only, no homophones (じ/ぢ ず/づ お/を), confusables and voicing first', () => {
  const all = K.GROUPS.map(g => g.index), r = rng(42);
  for (let rep = 0; rep < 20; rep++) for (const it of K.ITEMS) {
    for (const u of [all, all.slice(0, it.group + 1)]) {
      const d = K.distractors(it, u, r), opts = [it].concat(d);
      assert.equal(d.length, 3, it.id);
      assert.ok(!d.includes(it));
      assert.ok(d.every(o => o.script === it.script && u.includes(o.group)), it.id);
      assert.equal(new Set(opts.map(o => o.romaji)).size, 4, 'homophone in ' + opts.map(o => o.kana).join(''));
    }
  }
  for (let rep = 0; rep < 20; rep++) {
    assert.ok(!K.distractors(kid('h:じ'), all, r).some(o => o.kana === 'ぢ'));
    assert.ok(!K.distractors(kid('h:づ'), all, r).some(o => o.kana === 'ず'));
    assert.ok(!K.distractors(kid('h:お'), all, r).some(o => o.kana === 'を'));
    assert.ok(!K.distractors(kid('k:ヲ'), all, r).some(o => o.kana === 'オ'));
    assert.ok(K.distractors(kid('k:シ'), all, r).some(o => o.kana === 'ツ'), 'シ gets ツ');
    assert.ok(K.distractors(kid('h:か'), all, r).some(o => o.kana === 'が'), 'か gets が (voicing pair)');
    assert.equal(K.distractors(kid('h:ぱ'), all, r).filter(o => o.kana === 'は' || o.kana === 'ば').length, 2, 'ぱ gets は and ば');
  }
  // 只解锁了 あ行 时，干扰项只能来自 あ行
  assert.ok(K.distractors(kid('h:お'), [0], r).every(o => 'あいうえ'.includes(o.kana)));
  assert.equal(K.confusablesOf(kid('h:ね')).map(o => o.kana).join(''), 'れわ');
});
t('example words come from the vocab list, earliest lesson, not inside a yoon; rule cards have examples', () => {
  for (const it of K.ITEMS) for (const w of K.examples(it, words, 2)) assert.ok(w.reading.includes(it.kana), it.id + ' ' + w.reading);
  assert.ok(K.examples(kid('h:し'), words, 5).every(w => /し(?![ゃゅょ])/.test(w.reading)));
  assert.equal(K.examples(kid('k:ティ'), words, 1)[0].reading, 'パーティー');
  assert.equal(K.examples(kid('h:か'), words, 1)[0].lesson, 1);
  for (const r of K.RULES) {
    const ex = K.ruleExamples(r, words);
    assert.ok(ex.length >= 3, r.id + ' has ' + ex.length);
    if (r.mark.length === 1) assert.ok(ex.every(w => w.reading.includes(r.mark)), r.id);
  }
  assert.ok(K.hasLongVowel('せんせい') && K.hasLongVowel('おかあさん') && K.hasLongVowel('きょうし') && !K.hasLongVowel('かいしゃ'));
});
t('kana taskDone: due reviewed + new-group quota used', () => {
  const st = K.blankState();
  assert.ok(!K.taskDone(st, 1000));
  for (const g of [0, 1, 2]) K.GROUPS[g].items.forEach(it => K.apply(st, it, 'read', true, 1000));
  assert.ok(K.taskDone(st, 1000));
  assert.ok(!K.taskDone(st, 1001), 'reviews due next day');
});
t('kana storage: own key, sanitize rejects unknown ids / bad boxes, backup round-trip, old vocab-only backup leaves kana alone', () => {
  assert.equal(K.KEY, 'minna-kana-v1'); assert.notEqual(K.KEY, 'minna-srs-v1');
  assert.throws(() => K.sanitize({}));
  const s = K.sanitize({ cards: { 'h:か': { read: { box: 3, due: 10, ok: 2, ng: 1, lastOk: true } }, 'h:ゐ': { read: { box: 2, due: 1 } }, 'h:き': { read: { box: 0, due: 1 }, listen: { box: 6, due: 1 } }, '1|私|わたし': { jazh: { box: 2, due: 1 } } },
    groupLog: { day: 5, groups: [0, 99, 'x'] }, highWater: 999, prefs: { romaji: false } });
  assert.deepEqual(Object.keys(s.cards), ['h:か']);
  assert.deepEqual(s.groupLog, { day: 5, groups: [0] });
  assert.equal(s.highWater, 40); assert.equal(s.prefs.romaji, false);
  assert.equal(K.blankState().prefs.romaji, true);
  const vocab = Core.blankState(); Core.applyAnswer(vocab, words[0], 'jazh', true, 10);
  const kana = K.blankState(); K.apply(kana, kid('h:あ'), 'read', true, 10);
  const vocabBefore = JSON.stringify(vocab);
  const file = JSON.parse(JSON.stringify(K.buildBackup(vocab, kana, '2026-12-14T00:00:00Z')));
  assert.equal(JSON.stringify(vocab), vocabBefore, 'kana answers never touch vocab state');
  assert.deepEqual(Object.keys(file), ['app', 'exported', 'state', 'kana']);
  const back = K.parseBackup(file, K.blankState());
  assert.ok(back.hasKana); assert.deepEqual(back.kana, kana); assert.deepEqual(back.state, Core.sanitizeState(vocab));
  const mine = K.blankState(); K.apply(mine, kid('k:ア'), 'read', true, 20);
  const old = K.parseBackup({ app: 'minna-srs', exported: 'x', state: vocab }, mine);
  assert.ok(!old.hasKana); assert.equal(old.kana, mine, 'old backup: kana progress unchanged');
  assert.deepEqual(Object.keys(old.state.cards), [words[0].id]);
  assert.equal(K.parseBackup({ cards: vocab.cards }, mine).kana, mine, 'bare state object also accepted');
  assert.throws(() => K.parseBackup({ state: vocab, kana: { nope: 1 } }, mine));
});

// ================= v3：发音 / 同步合并 / 自加单词 =================
t('pickVoice: Apple ja-JP local > other ja-JP (local first) > ja > none', () => {
  const v = (name, lang, local, uri) => ({ name, lang, localService: !!local, voiceURI: uri || name });
  const apple = v('Kyoko', 'ja-JP', true, 'com.apple.voice.compact.ja-JP.Kyoko');
  const appleRemote = v('O-ren', 'ja-JP', false);
  const google = v('Google 日本語', 'ja-JP', false), localJa = v('Microsoft Haruka', 'ja-JP', true), jaOnly = v('Generic', 'ja', true), en = v('Samantha', 'en-US', true);
  assert.equal(Core.pickVoice([en, jaOnly, google, localJa, apple]), apple);
  assert.equal(Core.pickVoice([en, jaOnly, google, appleRemote]), appleRemote, 'Apple name without com.apple uri still counts');
  assert.equal(Core.pickVoice([en, jaOnly, google, localJa]), localJa, 'local ja-JP beats remote ja-JP');
  assert.equal(Core.pickVoice([en, jaOnly, google]), google, 'ja-JP beats bare ja');
  assert.equal(Core.pickVoice([en, jaOnly]), jaOnly);
  assert.equal(Core.pickVoice([en, v('Otoya', 'ja_JP', true)]).name, 'Otoya', 'Android-style ja_JP');
  assert.equal(Core.pickVoice([en, v('Javanese', 'jv-ID', true)]), null);
  assert.equal(Core.pickVoice([]), null); assert.equal(Core.pickVoice(undefined), null);
  // iOS：Eddy 等趣味语音也是 com.apple、ja-JP、本机，且排在前面；必须选 O-ren（优化音质）
  const eddy = v('Eddy (日语（日本）)', 'ja-JP', true, 'com.apple.eloquence.ja-JP.Eddy');
  const flo = v('Flo', 'ja-JP', true, 'com.apple.eloquence.ja-JP.Flo');
  const orenEnh = v('O-ren（优化音质）', 'ja-JP', true, 'com.apple.voice.enhanced.ja-JP.O-ren');
  const kyokoC = v('Kyoko', 'ja-JP', true, 'com.apple.voice.compact.ja-JP.Kyoko');
  assert.equal(Core.pickVoice([eddy, flo, kyokoC, orenEnh]), orenEnh, 'enhanced O-ren beats Eddy/Flo/compact Kyoko');
  assert.equal(Core.pickVoice([eddy, flo, kyokoC]), kyokoC, 'real Apple voice beats novelty voices');
  assert.equal(Core.pickVoice([eddy, google]), google, 'novelty voice loses even to Google ja-JP');
  assert.equal(Core.pickVoice([eddy, flo]), null, 'novelty only: no voice object, speak by lang = system default');
  assert.equal(Core.pickVoice([eddy, flo, kyokoC], eddy.voiceURI), kyokoC, 'saved Eddy pick is ignored');
  assert.equal(Core.pickVoice([eddy, orenEnh, kyokoC], kyokoC.voiceURI), kyokoC, 'user choice wins');
  assert.equal(Core.pickVoice([eddy, orenEnh], 'gone'), orenEnh, 'missing user choice falls back to auto');
  assert.deepEqual(Core.jaVoices([en, eddy, flo, kyokoC, jaOnly]), [kyokoC, jaOnly], 'novelty voices hidden from the list');
});
t('records get t (ms) on answer; auto-opened direction has t=0; sanitize keeps t, old records → t=0', () => {
  const st = Core.blankState(), w = words[1];
  Core.applyAnswer(st, w, 'jazh', true, 10, 1234);
  assert.equal(st.cards[w.id].jazh.t, 1234); assert.equal(st.cards[w.id].zhja.t, 0);
  const ks = K.blankState(); K.apply(ks, kid('h:い'), 'read', true, 10, 99);
  assert.deepEqual([ks.cards['h:い'].read.t, ks.cards['h:い'].listen.t], [99, 0]);
  assert.equal(Core.sanitizeState({ cards: { a: { jazh: { box: 2, due: 5 } } } }).cards.a.jazh.t, 0);
  assert.equal(Core.sanitizeState(st).cards[w.id].jazh.t, 1234);
});
const rec = (box, t) => (t === undefined ? { box, due: 1, ok: 0, ng: 0, lastOk: null } : { box, due: 1, ok: 0, ng: 0, lastOk: null, t });
t('merge: newer t wins per word per direction; missing t = 0; tie keeps local; union of words', () => {
  const L = Core.sanitizeState({ cards: { a: { jazh: rec(3, 200), zhja: rec(2, 100) }, b: { jazh: rec(4) }, c: { jazh: rec(1, 50) }, onlyL: { jazh: rec(2, 5) } } });
  const R = Core.sanitizeState({ cards: { a: { jazh: rec(1, 150), zhja: rec(5, 300) }, b: { jazh: rec(2, 1) }, c: { jazh: rec(4, 50) }, onlyR: { zhja: rec(3, 7) } } });
  const m = Core.mergeState(L, R);
  assert.deepEqual([m.cards.a.jazh.box, m.cards.a.zhja.box], [3, 5], 'per direction');
  assert.equal(m.cards.b.jazh.box, 2, 'local without t counts as 0');
  assert.equal(m.cards.c.jazh.box, 1, 'tie keeps local');
  assert.deepEqual(Object.keys(m.cards).sort(), ['a', 'b', 'c', 'onlyL', 'onlyR']);
  assert.deepEqual(Core.sanitizeState(m), m, 'result is a valid state');
});
t('merge: newLog per day (later day wins, same day = union ≥ max), highWater max, prefs local', () => {
  const L = Object.assign(Core.blankState(), { newLog: { day: 9, ids: ['a', 'b'] }, highWater: 3, prefs: { spellSelf: true } });
  const R = Object.assign(Core.blankState(), { newLog: { day: 9, ids: ['b', 'c', 'd'] }, highWater: 5, prefs: { spellSelf: false } });
  const m = Core.mergeState(L, R);
  assert.deepEqual(m.newLog, { day: 9, ids: ['a', 'b', 'c', 'd'] });
  assert.ok(Core.newUsed(m.newLog, 9) >= Math.max(Core.newUsed(L.newLog, 9), Core.newUsed(R.newLog, 9)));
  assert.equal(m.highWater, 5); assert.equal(m.prefs.spellSelf, true);
  assert.deepEqual(Core.mergeState(L, Object.assign(Core.blankState(), { newLog: { day: 10, ids: ['z'] } })).newLog, { day: 10, ids: ['z'] });
  assert.deepEqual(Core.mergeState(Object.assign(Core.blankState(), { newLog: { day: 11, ids: [] } }), R).newLog, { day: 11, ids: [] });
  // 假名：groupLog 同理
  const kl = Object.assign(K.blankState(), { groupLog: { day: 3, groups: [0] }, highWater: 1 }), kr = Object.assign(K.blankState(), { groupLog: { day: 3, groups: [1] }, highWater: 2 });
  const km = K.merge(kl, kr);
  assert.deepEqual([km.groupLog, km.highWater], [{ day: 3, groups: [0, 1] }, 2]);
});
t('merge: reset on one device (resetAt) drops older records instead of restoring them', () => {
  const old = Core.sanitizeState({ cards: { a: { jazh: rec(5, 100) }, b: { jazh: rec(3, 900), zhja: rec(1, 0) } }, highWater: 7, newLog: { day: 1, ids: ['a'] } });
  const reset = Object.assign(Core.blankState(), { resetAt: 500, highWater: 0 });
  const m = Core.mergeState(reset, old);
  assert.deepEqual(Object.keys(m.cards), ['b'], 'a predates reset, b studied after');
  assert.deepEqual(Object.keys(m.cards.b).sort(), ['jazh', 'zhja'], 'placeholder t=0 kept with its word');
  assert.deepEqual([m.highWater, m.resetAt, m.newLog.day], [0, 500, 0]);
  assert.equal(Core.sanitizeState(m).resetAt, 500);
  assert.deepEqual(Object.keys(Core.mergeState(old, reset).cards), ['b'], 'symmetric');
});
t('merge: kana cards and custom words (newer updated wins, tombstones are not resurrected)', () => {
  const kl = K.sanitize({ cards: { 'h:か': { read: rec(2, 10) } } }), kr = K.sanitize({ cards: { 'h:か': { read: rec(4, 20) }, 'h:き': { read: rec(1, 5) } } });
  const km = K.merge(kl, kr);
  assert.deepEqual([km.cards['h:か'].read.box, Object.keys(km.cards).length], [4, 2]);
  const cw = (id, base, updated, extra) => Object.assign({ id, lesson: 1, base, reading: base, meaning: 'x', created: 1, updated }, extra);
  const lc = [cw('u:a', 'アア', 5), { id: 'u:b', deleted: true, updated: 9 }, cw('u:c', 'カカ', 3)];
  const rc = [cw('u:a', 'イイ', 7), cw('u:b', 'ウウ', 8), cw('u:c', 'キキ', 3), cw('u:d', 'エエ', 1)];
  const mc = Core.mergeCustom(lc, rc), by = id => mc.find(c => c.id === id);
  assert.equal(by('u:a').base, 'イイ', 'newer remote edit wins');
  assert.ok(by('u:b').deleted, 'local tombstone (newer) beats older remote copy');
  assert.equal(by('u:c').base, 'カカ', 'tie keeps local');
  assert.ok(by('u:d'), 'remote-only added');
  assert.ok(Core.mergeCustom(rc, lc).find(c => c.id === 'u:b').deleted, 'tombstone wins from either side');
  const b = K.mergeBackup({ state: Core.blankState(), kana: kl, custom: lc }, { state: Core.blankState(), kana: kr, custom: rc });
  assert.deepEqual(Object.keys(b), ['state', 'kana', 'custom']);
  assert.equal(Core.withCustom([], b.custom).length, 3, 'tombstoned word not shown');
});
t('custom word validation: required fields, kana-only reading, kana writing may omit reading, lesson 1-50', () => {
  const ck = o => Core.checkCustom(Object.assign({ base: '', reading: '', meaning: '', lesson: 3 }, o), words, []);
  let r = ck({ base: '鉛筆削り', reading: 'えんぴつけずり', meaning: '卷笔刀' });
  assert.ok(r.ok, JSON.stringify(r.errors)); assert.deepEqual(r.value, { lesson: 3, base: '鉛筆削り', reading: 'えんぴつけずり', meaning: '卷笔刀' });
  assert.ok(ck({ base: '鉛筆削り', reading: 'enpitsu', meaning: 'x' }).errors.reading);
  assert.ok(ck({ base: '鉛筆削り', reading: '', meaning: 'x' }).errors.reading, 'kanji needs a reading');
  r = ck({ base: 'ホッチキス', meaning: '订书机' }); assert.ok(r.ok); assert.equal(r.value.reading, 'ホッチキス');
  assert.ok(ck({ base: 'ホッチキス', reading: 'ほっちきす', meaning: 'x' }).errors.reading, 'kana writing: reading must equal writing');
  assert.equal(ck({ base: 'ﾎｯﾁｷｽ', reading: 'ﾎｯﾁｷｽ', meaning: 'x' }).ok, true, 'half-width kana reading accepted (NFKC)');
  assert.equal(ck({ base: '鉛筆削り', reading: 'ｴﾝﾋﾟﾂ', meaning: 'x' }).value.reading, 'エンピツ');
  assert.ok(ck({ base: '静か（な）', reading: 'しずか', meaning: 'x' }).errors.base);
  assert.ok(ck({ base: 'あ', meaning: '' }).errors.meaning);
  for (const lesson of [0, 51, 'x', 2.5]) assert.ok(ck({ base: 'ああ', meaning: 'x', lesson }).errors.lesson, String(lesson));
});
t('custom word duplicates: exact (writing+reading, same lesson) blocked; same in other lesson / same writing or reading → warning only', () => {
  const sensei = find(1, '先生（せんせい）：老师（称呼）');
  let r = Core.checkCustom({ base: '先生', reading: 'せんせい', meaning: '老师', lesson: 1 }, words, []);
  assert.equal(r.dup, sensei); assert.ok(!r.ok);
  r = Core.checkCustom({ base: '先生', reading: 'せんせい', meaning: '老师', lesson: 5 }, words, []);
  assert.ok(r.ok && !r.dup); assert.ok(r.matches.some(m => m.w === sensei && m.sameBase && m.sameRead));
  r = Core.checkCustom({ base: '先生', reading: 'さきお', meaning: '人名', lesson: 1 }, words, []);
  assert.ok(r.ok); assert.ok(r.matches.some(m => m.w === sensei && m.sameBase && !m.sameRead), 'same writing');
  r = Core.checkCustom({ base: '専制', reading: 'せんせい', meaning: '专制', lesson: 1 }, words, []);
  assert.ok(r.ok); assert.ok(r.matches.some(m => m.w === sensei && m.sameRead && !m.sameBase), 'same reading');
  const mine = [{ id: 'u:x1', lesson: 2, base: '卷笔刀', reading: 'けんぴつとう', meaning: 'x', created: 1, updated: 1 }];
  r = Core.checkCustom({ base: '卷笔刀', reading: 'けんぴつとう', meaning: 'y', lesson: 2 }, words, mine);
  assert.equal(r.dup && r.dup.id, 'u:x1', 'existing custom words checked too');
  assert.ok(Core.checkCustom({ base: '卷笔刀', reading: 'けんぴつとう', meaning: 'y', lesson: 2 }, words, [{ id: 'u:x1', deleted: true, updated: 2 }]).ok, 'deleted word no longer blocks');
  assert.deepEqual(Core.sanitizeCustom([mine[0], { id: 'bad', lesson: 1, base: 'a', reading: 'a', meaning: 'a', updated: 1 }, { id: 'u:x2', lesson: 99, base: 'あ', meaning: 'a', updated: 1 }, null, mine[0]]).map(c => c.id), ['u:x1']);
});
t('custom words join their lesson: stats, new-word order (after the lesson\'s own words), SRS', () => {
  const c = { id: 'u:k1', lesson: 1, base: '鉛筆削り', reading: 'えんぴつけずり', meaning: '卷笔刀', created: 1, updated: 1 };
  const all = Core.withCustom(words, [c, { id: 'u:gone', deleted: true, updated: 1 }]);
  const l1 = words.filter(w => w.lesson === 1).length;
  assert.equal(all.length, words.length + 1);
  const cw = all.find(w => w.id === 'u:k1');
  assert.ok(cw.custom); assert.equal(cw.reading, 'えんぴつけずり'); assert.deepEqual(cw.alts, ['えんぴつけずり']); assert.equal(cw.display, '鉛筆削り');
  assert.equal(all.indexOf(cw), l1, 'placed right after lesson 1 vocab, before lesson 2');
  assert.equal(Core.lessonStats(all, {}, 1).total, l1 + 1);
  const st = Core.blankState();
  Core.applyAnswer(st, cw, 'jazh', true, 50);
  assert.equal(Core.lessonStats(all, st.cards, 1).ready, 1);
  const cards = {}; words.filter(w => w.lesson === 1).forEach(w => { cards[w.id] = { jazh: { box: 2, due: 999 } }; });
  assert.deepEqual(Core.pickNew(all, cards, [1], null, 60).map(w => w.id), ['u:k1'], 'custom word is the next new word once L1 vocab is started');
  assert.ok(Core.checkSpelling('えんぴつけずり', cw));
});
t('backups: old vocab-only v1 file (no t), v2 file (kana, no custom) and v3 file (custom) all import', () => {
  const v1 = { app: 'minna-srs', exported: '2026-12-01', state: { v: 1, cards: { [words[0].id]: { jazh: { box: 3, due: 20400, ok: 2, ng: 0, lastOk: true } } }, newLog: { day: 20400, ids: [words[0].id] }, highWater: 1, prefs: { spellSelf: false } } };
  const myKana = K.blankState(), myCustom = [{ id: 'u:m', lesson: 1, base: 'ああ', reading: 'ああ', meaning: 'x', created: 1, updated: 1 }];
  let r = K.parseBackup(v1, myKana, myCustom);
  assert.deepEqual([r.hasKana, r.hasCustom, r.kana === myKana, r.custom === myCustom], [false, false, true, true]);
  assert.deepEqual(r.state.cards[words[0].id].jazh, { box: 3, due: 20400, ok: 2, ng: 0, lastOk: true, t: 0 });
  r = K.parseBackup({ app: 'minna-srs', exported: 'x', state: v1.state, kana: { v: 1, cards: { 'h:あ': { read: { box: 2, due: 1 } } } } }, myKana, myCustom);
  assert.ok(r.hasKana && !r.hasCustom); assert.equal(r.kana.cards['h:あ'].read.t, 0);
  const file = JSON.parse(JSON.stringify(K.buildBackup(r.state, r.kana, 'now', myCustom)));
  assert.deepEqual(Object.keys(file), ['app', 'exported', 'state', 'kana', 'custom']);
  assert.ok(!JSON.stringify(file).includes('token'), 'no sync token in exports');
  r = K.parseBackup(file, K.blankState(), []);
  assert.ok(r.hasCustom); assert.deepEqual(r.custom, myCustom);
});
t('UI script compiles; storage keys unchanged; token kept only under minna-sync-v1', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  new Function(ui); // 只编译不运行
  for (const k of ["'minna-srs-v1'", "'minna-tab'", "'minna-custom-v1'", "'minna-sync-v1'"]) assert.ok(ui.includes(k), k);
  assert.ok(!/console\.(log|info|debug)/.test(ui), 'no logging in UI');
  assert.ok(!/payload\([^)]*sync/.test(ui), 'sync payload built without sync token');
  assert.ok(!/data-act="(export|import)"|exportData|importFile/.test(ui), 'export/import removed');
});

t('kana audio: every item maps to an existing audio/kana/*.mp3, every file is used, CREDITS.md lists every file', () => {
  const adir = path.join(dir, 'audio', 'kana');
  const files = fs.readdirSync(adir).filter(f => !f.startsWith('.')).sort();
  const used = new Set(K.ITEMS.map(it => {
    const p = K.audioPath(it);
    assert.match(p, /^audio\/kana\/[a-z]+\.mp3$/, it.id);
    assert.ok(fs.statSync(path.join(dir, p)).size > 1000, 'missing or empty ' + p);
    return path.basename(p);
  }));
  assert.equal(K.audioPath(kid('h:か')), K.audioPath(kid('k:カ')), 'hiragana/katakana share a file');
  assert.deepEqual([K.audioPath(kid('h:を')), K.audioPath(kid('h:ぢ')), K.audioPath(kid('h:づ'))], ['audio/kana/o.mp3', 'audio/kana/ji.mp3', 'audio/kana/zu.mp3']);
  assert.deepEqual(files, [...used].sort(), 'audio/kana holds exactly the referenced files');
  assert.equal(files.length, 107);
  const credits = fs.readFileSync(path.join(dir, 'audio', 'CREDITS.md'), 'utf8');
  for (const f of files) assert.ok(new RegExp('(^|[\\s|`/])' + f.replace('.', '\\.') + '([\\s|`]|$)', 'm').test(credits), 'CREDITS.md lacks ' + f);
});

t('furigana: reading sits only over kanji; okurigana and kana stay bare; fallback = whole word', () => {
  const f = Core.furiSegments;
  assert.deepEqual(f('行きます', 'いきます'), [['行', 'い'], ['きます', null]]);
  assert.deepEqual(f('会社員', 'かいしゃいん'), [['会社員', 'かいしゃいん']]);
  assert.deepEqual(f('お元気で', 'おげんきで'), [['お', null], ['元気', 'げんき'], ['で', null]]);
  assert.deepEqual(f('コンピューター室', 'コンピューターしつ'), [['コンピューター', null], ['室', 'しつ']]);
  assert.deepEqual(f('〜人', '〜じん'), [['〜', null], ['人', 'じん']]);
  assert.deepEqual(f('あなた', 'あなた'), [['あなた', null]]);
  assert.deepEqual(f('〜分', '〜ふん／〜ぷん'), [['〜分', '〜ふん／〜ぷん']], 'alternatives: whole-word ruby');
  let joined = 0;
  for (const w of words) { const s = f(w.base, w.reading); assert.equal(s.map(x => x[0]).join(''), w.base, w.raw); if (s.length > 1) joined++; }
  assert.ok(joined > 100, 'many words get split ruby: ' + joined);
});

// ================= v12：界面改版里的逻辑 =================
t('locked lessons fold into one row: range, single lesson, none locked, follows unlock', () => {
  const all = Core.lessonsOf(words);
  let f = Core.lockedFold(all, Core.unlockedLessons(words, {}, 0));
  assert.deepEqual([f.from, f.to, f.n], [2, 50, 49]);
  assert.equal(f.label, '第 2–50 课 · 未解锁，可提前学');
  f = Core.lockedFold(all, Core.unlockedLessons(words, {}, 3));
  assert.equal(f.label, '第 4–50 课 · 未解锁，可提前学');
  assert.equal(Core.lockedFold(all, all.slice(0, 49)).label, '第 50 课 · 未解锁，可提前学');
  assert.equal(Core.lockedFold(all, all), null);
});
t('recall hint: shown in the first 3 sessions only; counter parse tolerates junk; per mode', () => {
  assert.equal(Core.HINT_SESSIONS, 3);
  assert.deepEqual([1, 2, 3, 4, 50].map(Core.showHint), [true, true, true, false, false]);
  assert.deepEqual(Core.hintCounts(null), { recall: 0, kana: 0 });
  assert.deepEqual(Core.hintCounts('not json'), { recall: 0, kana: 0 });
  assert.deepEqual(Core.hintCounts('{"recall":-2,"kana":"x"}'), { recall: 0, kana: 0 });
  assert.deepEqual(Core.hintCounts('{"recall":3,"kana":1,"other":9}'), { recall: 3, kana: 1 });
  // 模拟 UI：每次会话开始计数 +1，第 4 次起不再显示
  let raw = null; const seen = [];
  for (let i = 0; i < 5; i++) { const h = Core.hintCounts(raw); h.recall++; raw = JSON.stringify(h); seen.push(Core.showHint(h.recall)); }
  assert.deepEqual(seen, [true, true, true, false, false]);
  assert.equal(Core.hintCounts(raw).kana, 0, 'kana sessions counted separately');
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes("'minna-hints-v1'"), 'hint key');
  assert.ok(!/KEY[^;]*minna-hints-v1[^;]*store\(/.test(ui) && !/store\(HINT_KEY/.test(ui), 'hint counter is not synced (no store())');
});

// ================= v13：生动版（吉祥物、每课图标、主屏 Web App、配色） =================
const Art = new Function(html.match(/<script id="art">([\s\S]*?)<\/script>/)[1] + '\nreturn Art;')();
t('25 lesson icons: one per lesson, unique motif and drawing, Feather-style 24×24 line art only', () => {
  assert.deepEqual(Object.keys(Art.LESSON).map(Number), Array.from({ length: 25 }, (_, i) => i + 1));
  const names = Object.values(Art.LESSON).map(x => x[0]), paths = Object.values(Art.LESSON).map(x => x[1]);
  assert.equal(new Set(names).size, 25, 'motif names unique');
  assert.equal(new Set(paths).size, 25, 'drawings unique');
  for (const p of paths) {
    assert.match(p, /^(<(path|rect|circle|line|polyline|polygon|ellipse)\b[^<>]*\/>)+$/, p.slice(0, 40)); // 只有基本图形
    assert.ok(!/\b(fill|stroke|style|class|transform)=/.test(p), 'no per-icon fill/stroke override: ' + p.slice(0, 40));
  }
  assert.ok(Art.glyph(5).includes('viewBox="0 0 24 24"') && Art.glyph(5).includes('class="i"'), 'same svg.i class as the ICON set');
  assert.deepEqual([1, 2, 7, 8, 14].map(Art.chipColor), ['blue', 'indigo', 'purple', 'blue', 'purple'], 'chip colours cycle through 7');
  assert.ok(Art.chip(3, true).includes('c-off') && Art.chip(3).includes('c-teal') && Art.chip(3).includes('aria-hidden="true"'));
  assert.ok(Art.chip(26) && Art.chip(50));
  assert.equal(Art.chip(51), '');
});
t('Lesson 1 samples and independent listening progress survive sync', () => {
  const pool = words.filter(w => w.lesson === 1);
  assert.equal(pool.length,45);
  for (const w of pool) {
    const ex = Core.examples.get(w.base);
    assert.ok(ex?.zh && ex.jp.includes(w.base.split('〜').pop()),w.base);
  }
  const st = Core.blankState(), now = Date.now(), day = Core.dayNum(new Date(now));
  const w = pool[8];
  Core.applyAnswer(st,w,'hear',false,day,now,true);
  const copy = Core.mergeState(Core.blankState(),Core.sanitizeState(JSON.parse(JSON.stringify(st))));
  assert.deepEqual(copy.cards,st.cards);
  assert.equal(Core.newUsed(copy.newLog,day),0);
  assert.equal(Core.dueCards(pool,copy.cards,day+1).length,0);
  assert.equal(Core.pickNew(pool,copy.cards,[1],copy.newLog,day).includes(w),true);
  assert.equal(Core.listeningSet(pool,copy.cards,day,45).includes(w),false);
  assert.equal(Core.listeningSet(pool,copy.cards,day+1,5)[0],w);
});
t('today queue: listening before learning stays out of reviews; extra study counts as done; nothing left = 100%', () => {
  const pool = words.filter(w => w.lesson === 1), st = Core.blankState();
  const now = new Date(2026, 2, 10, 23, 59, 50), day = Core.dayNum(now);
  const q = () => Core.todayQueue(pool, st, day, [1]);
  Core.applyAnswer(st, pool[0], 'hear', true, day, +now, true);
  assert.equal(Core.dueCards(pool, st.cards, day + 1).length, 0, 'heard but not learned: no review');
  assert.deepEqual([q().done, q().due, q().fresh], [0, 0, 20], '按课听力 on an unstudied word does not fill the today ring (answeredToday counts only cards with jazh)');
  pool.slice(0, 30).forEach(w => Core.applyAnswer(st, w, 'jazh', true, day, +now));
  assert.deepEqual([q().done, q().used, q().fresh, q().pct], [31, 30, 0, 100]);
  assert.equal(Core.lessonStats(pool, st.cards, 1).started, 30);
  const merged = Core.mergeState(Core.blankState(), Core.sanitizeState(JSON.parse(JSON.stringify(st))));
  assert.deepEqual(Core.todayQueue(pool, merged, day, [1]), q(), 'same after sync');
  const tq = Core.todayQueue(pool, st, day + 1, [1]);
  assert.deepEqual([tq.done, tq.due, tq.fresh], [0, 59, 15], 'next day: 30 说写 + 29 听音 due, 15 new left');
});
t('listening rounds prefer remaining words and fill extra practice without duplicates', () => {
  const pool = words.slice(0, 12), st = Core.blankState(), now = new Date(), day = Core.dayNum(now);
  pool.slice(0, 5).forEach(w => Core.applyAnswer(st, w, 'hear', true, day, +now, true));
  assert.deepEqual(Core.listeningSet(pool, st.cards, day, 5, true), pool.slice(5, 10));
  const extra = Core.listeningSet(pool, st.cards, day, 10, true);
  assert.deepEqual(extra.slice(0, 7), pool.slice(5));
  assert.equal(new Set(extra).size, 10);
  assert.equal(Core.listeningSet(pool.slice(0, 5), st.cards, day, 5, true).length, 5);
});
t('correct answers chime once, including listening and retries; wrong answers stay quiet', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  const recordSrc = ui.match(/^  function record\(ok\) \{[\s\S]*?^  \}/m)[0];
  const st = Core.blankState(), w = words[0], q = { w, opts: words.slice(0, 4) };
  const s = { mode: 'listen', queue: [q], i: 0, ok: 0, ng: 0, missed: [] };
  let sounds = 0, saves = 0;
  const record = new Function('Core', 'state', 'S', 'correctSound', 'save', 'today', 'shuffle', recordSrc + '\nreturn record;')(
    Core, st, s, () => sounds++, () => saves++, () => Core.dayNum(new Date()), a => a.slice());
  record(false);
  assert.deepEqual([sounds, saves, s.ng, s.missed.length], [0, 1, 1, 1]);
  s.queue = s.missed;
  record(true);
  assert.deepEqual([sounds, saves, s.ok, st.cards[w.id].hear.lastOk], [1, 1, 1, false], '复听 (retry) chimes but writes no progress: apply only when !c.retry');
  s.queue = [q];
  const box = st.cards[w.id].hear.box;
  record(true); record(true);
  assert.deepEqual([saves, st.cards[w.id].hear.box], [1, box], '按课听力 again the same day does not raise the 听音 box: apply only when !Core.heardToday');
  const w2 = words[1];
  s.queue = [{ w: w2, opts: words.slice(0, 4) }];
  record(true);
  assert.deepEqual([saves, st.cards[w2.id].hear.lastOk], [2, true], 'first listen of the day still counts');
  for (const mode of ['flash', 'spell', 'kana', 'zx']) {
    Object.assign(s, { mode, practice: true, phase: 'main', wrong: [] });
    record(true);
    record(false);
  }
  assert.deepEqual([sounds, saves], [8, 2]);
  assert.ok(ui.includes('data-act="answerSound"') && ui.includes('minna-answer-sound'));
});
t('mascot: five moods plus the 必勝 hachimaki, decorative SVG and accessible greeting even before kana completion', () => {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const MOODS = ['smile', 'cheer', 'sleepy', 'encourage', 'wink'];
  // 佩饰和表情分开，任何一张脸都能戴头巾
  for (const m of MOODS) assert.ok(Art.oni(m, '', 'hachimaki').includes('必勝') && Art.oni(m).includes('必勝') === false, m + ' can wear the hachimaki, and only when asked');
  // 「必勝」头巾：两端要顶到饭团的斜边上（x = 36.6 ∓ 26(y−17.4)/44.8），不然看着像浮在脸上
  const band = Art.GEAR.hachimaki.match(/class="hbw" d="M([\d.]+) (\d+)H([\d.]+)L([\d.]+) (\d+)H([\d.]+)/);
  assert.ok(band, 'the hachimaki has a band path');
  const riceEdge = (y, right) => (right ? 59.4 : 36.6) + (right ? 1 : -1) * 26 * (y - 17.4) / 44.8;
  for (const [x, y, right] of [[+band[1], +band[2], 0], [+band[3], +band[2], 1], [+band[4], +band[5], 1], [+band[6], +band[5], 0]])
    assert.ok(Math.abs(x - riceEdge(y, right)) < 0.6, 'band corner (' + x + ',' + y + ') sits on the rice edge ' + riceEdge(y, right).toFixed(1));
  assert.ok(+band[5] < 43.4, 'the band stays above the eyes (top of an r=3.6 eye at cy=47)');
  assert.ok(style.includes('.oni .hbt{fill:var(--oni-nori)}'), 'white band, black 必勝');
  for (const m of MOODS) { const s = Art.oni(m); assert.ok(s.includes('aria-hidden="true"') && s.includes('class="rice"') && s.includes('class="nori"'), m); }
  assert.equal(new Set(MOODS.map(m => Art.oni(m))).size, MOODS.length, 'every mood draws a different face');
  assert.deepEqual(Object.keys(Art.FACE), MOODS, 'FACE holds exactly these moods');
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('aria-label="今日完成 ') && ui.includes('listen-face'));
  const kanaHome = ui.match(/^  function kanaHome\(\) \{[\s\S]*?^  \}/m)[0];
  assert.ok(kanaHome.includes('kDailyPanel(t, u)') && ui.includes('aria-label="今日假名完成 '), 'kana home: same today ring as 单词');
  assert.equal((ui.match(/buddyFace\(q\.pct\)/g) || []).length, 2, '单词 and 假名 rings use the same face rule');
  // 脸只跟今日进度走（主人 2026-12-28 定的）：0% 微笑，1–99% 必勝头巾，100% 欢呼撒花瓣
  assert.ok(!ui.includes('reviewHeavy(due') && !/buddyGear = [^;]*reviewHeavy/.test(ui), 'the hachimaki no longer depends on the review backlog');
  assert.ok(/buddyGear = pct > 0 && pct < 100 \? 'hachimaki' : ''/.test(ui), '1–99% wears the hachimaki');
  assert.ok(/buddyPetals = pct >= 100/.test(ui), '100% celebrates');
  assert.ok(!ui.includes('kanaStarted'), 'the unused kana started-count is gone');
  assert.ok(!ui.includes('REVIEW_WARN'), 'the old fixed threshold is gone');
  // 首页那句「建议先复习」还是按积压算，和脸分开
  const heavy = new Function(ui.match(/const REVIEW_FLOOR = [^;]+;/)[0] + ui.match(/const reviewHeavy = [^;]+;/)[0] + 'return reviewHeavy;')();
  assert.ok(!heavy(100, 2000) && !heavy(20, 10) && heavy(21, 10) && heavy(120, 200) && !heavy(120, 400),
    'the 建议先复习 hint still scales with what the learner has started');
  assert.equal((ui.match(/reviewHeavy\(q\.due/g) || []).length, 1, 'the backlog rule now drives only the hint');
  assert.ok(ui.includes('和饭团君打招呼') && ui.includes('studyMeter()'));
  // 互动：点一下换动作、答错鼓劲、升到 5 级撒花
  // 专项列表：每一行都要有 5 个点，没学过的也画灰的；亮点不加描边（和单词、假名一致）
  assert.ok(/const zDots = r => \{\s*const lv = r\.read \? ZxCore\.level\(r\) : 0;/.test(ui), 'every 专项 row draws its dots, studied or not');
  assert.ok(!/\.zterm \.lv i\.on\{[^}]*box-shadow/.test(style), 'the filled dot has no ring of its own');
  // 点一下只换脸，进度带来的花瓣和头巾要留着
  assert.ok(ui.includes("(buddyPetals || buddyGear ? ['hop', 'wink', 'cheer'] : ['hop', 'wave', 'wink'])"), 'decorated states cycle hop/wink/cheer, the rest hop/wave/wink');
  assert.ok(ui.includes("Art.oni(act, 'hop', buddyGear)"), 'swapping the face keeps the hachimaki');
  assert.ok(/if \(buddyPetals\) \{[\s\S]*?insertAdjacentHTML\('beforebegin', petals\(\)\)/.test(ui), 'every tap at 100% lets the petals fall again');
  // 把 buddyFace 整个抠出来真跑一遍，而不是比源码文本：只比文本的话，
  // 「微笑不带头巾」「睡觉排到 100% 前面」这类回归照样能过（审查时用变异测试验过）
  const bf = ui.match(/function buddyFace[\s\S]*?\n  \}/)[0];
  const faceRule = away => new Function('Art', 'partyOni', 'lastStudyDay', 'today', 'AWAY_DAYS',
    'let buddyTap, buddyGear, buddyPetals;' + bf + 'return p => [buddyFace(p), buddyGear, buddyPetals, buddyTap];')(
    { oni: (m, c, g) => m + '/' + (g || '') }, () => 'party', () => (away ? 1 : 10), () => 10, 3);
  const fresh = faceRule(false), gone = faceRule(true);
  assert.deepEqual(fresh(0), ['smile/', '', false, -1], '0%：光微笑，没有头巾');
  for (const p of [1, 50, 68, 99]) assert.deepEqual(fresh(p), ['smile/hachimaki', 'hachimaki', false, -1], p + '%：微笑戴头巾');
  assert.deepEqual(fresh(100), ['party', '', true, -1], '100%：欢呼撒花瓣，摘掉头巾');
  assert.deepEqual(gone(0), ['sleepy/', '', false, -1], '0% 且 3 天没动：睡觉');
  assert.deepEqual(gone(100), ['party', '', true, -1], '100% 压过「久没来」');
  assert.equal((ui.match(/prevOk\(\) \+ prevNg\(\)/g) || []).length, 4, 'every study card can show the encouragement face');
  assert.ok(ui.includes("Art.oni('encourage','nod')") && ui.includes('S.leveled = c.w'), 'wrong answer encourages, mastering a word celebrates');
  // 庆祝只有一种：欢呼 + 跳一下 + 花瓣飘落（和启动画面同一片花瓣），没有别的彩带
  assert.ok(ui.includes("const partyOni = () => petals() + Art.oni('cheer', 'hop')") && (ui.match(/partyOni\(\)/g) || []).length === 2, 'one celebration gesture, used by the ring and the mastery card');
  assert.ok(!/class="cf"|oni-party/.test(html), 'the confetti variant is gone');
  assert.ok(style.includes('.petals svg{') && style.includes('fill:var(--petal)') && /@keyframes petal-fall\{[\s\S]*?opacity:0\}\}/.test(style), 'petals use the splash petal colour and fade out on their own');
  assert.ok(/const timer = setTimeout\(skip, 1400\)/.test(ui) && ui.includes("app.addEventListener('click', skip"), 'the celebration clears itself and can be tapped away');
  assert.ok(!/积分|连胜|徽章|streak/i.test(ui.replace(/\/\/.*$/gm, '')), 'no gamification copy');
});
t('progress UI: early start for locked lessons and kana groups, soft goals, listening inside the daily queue', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('data-act="early"') && ui.includes('early: d =>') && ui.includes('state.highWater = Math.max'));
  assert.ok(ui.includes('data-act="kearly"') && ui.includes('kearly: () =>') && ui.includes('KanaCore.pickMoreGroups'));
  assert.ok(ui.includes('data-act="flashL"') && ui.includes("d.dir === 'hear' ? listenQ(d.w, words)"));
  assert.ok(!ui.includes('data-act="daily"') && !ui.includes('LISTEN_PER_DAY'), 'no separate daily listening goal');
  assert.ok(ui.includes('class="bar seg3"') && ui.includes('const reviewHeavy ='), 'one progress bar, and the backlog hint is relative to what the learner started');
});
t('design consistency (DESIGN.md): colours only from tokens, mastered mark per tab, one progress bar, one button and done wording, no top-bar stats', () => {
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const tokenBlocks = [/^:root\{color-scheme:light dark;[\s\S]*?\}\n/m, /@media \(prefers-color-scheme:dark\)\{:root\{[\s\S]*?\}\}/, /@media \(prefers-contrast:more\)\{:root\{[\s\S]*?\}\}/, /@media \(prefers-contrast:more\) and \(prefers-color-scheme:dark\)\{:root\{[\s\S]*?\}\}/];
  const blocks = tokenBlocks.map(re => css.match(re)[0]);
  let rest = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const b of blocks) rest = rest.replace(b.replace(/\/\*[\s\S]*?\*\//g, ''), '');
  assert.deepEqual(rest.match(/#[0-9a-f]{3,8}\b/gi) || [], [], 'hex colours outside the four token blocks');
  const keys = b => new Set([...b.matchAll(/(--[\w-]+):/g)].map(m => m[1]));
  const light = keys(blocks[0]);
  blocks.slice(1).forEach((b, i) => { for (const k of keys(b)) assert.ok(light.has(k), 'block ' + (i + 1) + ' token ' + k + ' has no light value'); });
  for (const k of [...light].filter(k => /^--(accent|pink|num|wlv|klv|nlv|green|red|ok|ng|learn)/.test(k)))
    blocks.slice(1).forEach((b, i) => assert.ok(keys(b).has(k), 'block ' + (i + 1) + ' misses ' + k));
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(!/class="badge">已掌握/.test(ui), 'mastered = soft tint row, no badge');
  assert.ok(!/\.known\b|' known'/.test(css + ui), '单词 and 专项 lists: mastered = 5 full dots only, no row tint');
  assert.ok(css.includes('.kc.m{background:var(--kc-known)}'), '假名 grid keeps its soft pink mastered cell');
  assert.equal((ui.match(/progBar\(s, '(词|张)'\)/g) || []).length, 1, 'progress bar only on 单词 lesson cards');
  assert.ok(!ui.includes('function zxOverview') && /ROOT = \{[^}]*zx: zxTiles/.test(ui), '专项 home is the tile page');
  assert.ok(/'<div class="th">[\s\S]{0,120}zSticker\(t\.key\)[\s\S]{0,40}zSquares\(items\)/.test(ui), 'each 专项 tile: name, sticker, 10 squares');
  assert.ok(/length: 10 \}/.test(ui.slice(ui.indexOf('function zSquares'), ui.indexOf('function zxTiles'))), '10 level squares');
  const zt = ui.slice(ui.indexOf('function zxTiles'), ui.indexOf('function zxTiles') + 1500);
  assert.ok(/if \(due\) status = [^;]*;/.test(zt) && !/if \(due\) status = [^;]*Art\.oni/.test(zt) && zt.includes("Art.oni('smile')") && zt.includes("Art.oni('cheer', 'hop')"), '专项 status card: mascot only when empty or done');
  assert.ok(!ui.includes('圆点表示认读等级'), 'dots show the lowest skill, not 认读');
  for (const old of ['开始今日假名', '练习这组', '继续学新卡', '开始：数字', '开始复习', '个新词</button>', '今日假名任务', '今日新词和复习已完成', '今天的复习已完成', '今日复习：', '继续（还有', '继续：'])
    assert.ok(!ui.includes(old), 'old wording: ' + old);
  assert.ok(ui.includes("const doneLine = (done, due) => done ? '今天的学习完成了。'") && (ui.match(/doneLine\(/g) || []).length >= 5, 'one done sentence in all three tabs');
  const tops = ui.match(/top\.innerHTML = '[^']*/g) || [];
  assert.ok(tops.length === 2 && tops.some(x => x === "top.innerHTML = '") && tops.some(x => x.includes('ztools')), 'no stats line in the top bar; only 专项 tools');
  const doc = fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf8'), agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  for (const w of ['开始学习', '继续学习', '再学 10 个', '今天的学习完成了。', '学这组', '--learn-a', '--kc-known', '专项首页', '10 个方格', '贴纸']) assert.ok(doc.includes(w), 'DESIGN.md mentions ' + w);
  assert.ok(agents.includes('DESIGN.md'), 'AGENTS.md points to DESIGN.md');
});
const pngSize = f => { const b = fs.readFileSync(f); assert.equal(b.toString('latin1', 1, 4), 'PNG', f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
t('manifest: valid JSON, relative start_url/scope, standalone, icon files exist at their declared pixel size; head links them', () => {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
  for (const k of ['name', 'short_name', 'background_color', 'theme_color']) assert.ok(m[k], k);
  assert.deepEqual([m.start_url, m.scope, m.display], ['./', './', 'standalone']);
  assert.ok(m.icons.some(i => i.sizes === '192x192') && m.icons.some(i => i.sizes === '512x512') && m.icons.some(i => i.purpose === 'maskable'));
  for (const i of m.icons) {
    assert.ok(!/^\/|^https?:/.test(i.src), 'relative src ' + i.src);
    const [w, h] = pngSize(path.join(dir, i.src)), [dw, dh] = i.sizes.split('x').map(Number);
    assert.deepEqual([w, h], [dw, dh], i.src);
  }
  assert.deepEqual(pngSize(path.join(dir, 'icons/favicon-32.png')), [32, 32]);
  const head = html.slice(0, html.indexOf('</head>'));
  for (const s of ["m.rel = 'manifest'; m.href = 'manifest.webmanifest'", 'rel="apple-touch-icon" href="icons/apple-touch-icon-180.png"', 'apple-mobile-web-app-capable', 'apple-mobile-web-app-status-bar-style', 'name="apple-mobile-web-app-title" content="大家的日语"',
    'theme-color" media="(prefers-color-scheme: light)', 'theme-color" media="(prefers-color-scheme: dark)']) assert.ok(head.includes(s), s);
  assert.ok(!/(href|src)="\//.test(head), 'no root-absolute URLs (site lives under /minna-app/)');
});
const ta = async (name, fn) => { await fn(); n++; console.log('  ok  ' + name); };
await ta('sw.js: parses; precaches files that exist; never touches api.github.com; mp3 cache-first with 206 ranges; page network-first; registered only on http(s)', async () => {
  const src = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  new Function(src);
  const vm = await import('node:vm');
  const ls = {}, store = new Map();
  const cache = { match: async u => store.get(String(u).replace(/^https:\/\/x\.io\/minna-app\//, './')) || store.get(String(u)), put: async (u, r) => store.set(String(u), r), addAll: async l => l.forEach(u => store.set(u, new Response('pre:' + u))) };
  const fetched = [];
  let online = true;
  const sb = { self: { addEventListener: (t, f) => { ls[t] = f; }, location: new URL('https://x.io/minna-app/sw.js'), registration: { scope: 'https://x.io/minna-app/' }, skipWaiting: () => {}, clients: { claim: () => {} } },
    caches: { open: async () => cache, keys: async () => [], delete: async () => true, match: (r) => cache.match(r.url || r) },
    fetch: async (u) => { const url = String(u.url || u); fetched.push(url); if (!online) throw new TypeError('offline'); return new Response(url.endsWith('.mp3') ? new Uint8Array(100) : 'net:' + url, { status: 200, headers: { 'Content-Type': url.endsWith('.mp3') ? 'audio/mpeg' : 'text/html' } }); },
    Response, Request, Headers, URL, AbortController, setTimeout, clearTimeout };
  vm.runInNewContext(src, sb);
  const PRE = vm.runInNewContext(src + ';PRECACHE', Object.assign({}, sb, { self: Object.assign({}, sb.self, { addEventListener() {} }) }));
  for (const f of PRE) if (f !== './') assert.ok(fs.existsSync(path.join(dir, f)), 'precache file exists: ' + f);
  const go = (url, init) => { let p = null; ls.fetch({ request: new Request(url, init), respondWith: x => { p = x; } }); return p; };
  assert.equal(go('https://api.github.com/gists/abc'), null, 'api.github.com not intercepted');
  assert.equal(go('https://api.github.com/gists/abc', { method: 'PATCH', body: '{}' }), null);
  assert.equal(go('https://x.io/minna-app/index.html', { method: 'POST', body: 'x' }), null, 'non-GET passes through');
  let r = await go('https://x.io/minna-app/audio/kana/ka.mp3', { headers: { Range: 'bytes=0-9' } });
  assert.deepEqual([r.status, r.headers.get('Content-Range'), (await r.arrayBuffer()).byteLength], [206, 'bytes 0-9/100', 10]);
  online = false;
  r = await go('https://x.io/minna-app/audio/kana/ka.mp3'); assert.equal(r.status, 200, 'mp3 served from cache offline');
  online = true;
  r = await go('https://x.io/minna-app/index.html'); assert.ok((await r.text()).startsWith('net:'), 'page: network first');
  online = false;
  r = await go('https://x.io/minna-app/'); assert.ok((await r.text()).startsWith('net:'), 'page: cache fallback offline (last network copy)');
  assert.ok(!store.has('https://api.github.com/gists/abc') && !fetched.some(u => u.includes('api.github.com')), 'nothing from api.github.com cached or fetched');
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.match(ui, /serviceWorker\.register\('sw\.js'\)/); assert.match(ui, /\/\^https\?:\$\/\.test\(location\.protocol\)/, 'skip on file://');
  assert.match(ui, /navigator\.storage\.persist/);
  assert.ok(ui.includes('添加到主屏幕') && ui.includes('display-mode: standalone'));
});
t('every new colour token has light, dark, increased-contrast light and increased-contrast dark values', () => {
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const block = re => { const m = css.match(re); assert.ok(m, String(re)); return m[1]; };
  const blocks = { light: block(/^:root\{color-scheme:light dark;([\s\S]*?)\}\n/m), dark: block(/@media \(prefers-color-scheme:dark\)\{:root\{([\s\S]*?)\}\}/),
    icLight: block(/@media \(prefers-contrast:more\)\{:root\{([\s\S]*?)\}\}/), icDark: block(/@media \(prefers-contrast:more\) and \(prefers-color-scheme:dark\)\{:root\{([\s\S]*?)\}\}/) };
  const NEW = ['--bar', '--pink', '--pink-fill', '--pink-text', '--pink-bg', '--chip-indigo', '--chip-teal', '--chip-green', '--chip-orange', '--chip-purple', '--chip-off', '--oni-rice', '--oni-line', '--oni-nori', '--oni-blush', '--oni-zz'];
  for (const [mode, b] of Object.entries(blocks)) for (const k of NEW) assert.match(b, new RegExp(k + ':(#[0-9a-f]{6}|rgba\\([^)]*\\))(?:[;}\\s]|$)', 'i'), mode + ' ' + k);
  assert.ok(css.includes('body.tab-kana{--bar:var(--pink-fill);--tint:var(--pink)') && css.includes('body.tab-kana{--bar:var(--pink)}'), 'kana tab tint and today ring = pink');
  for (const m of ['.chip', '.oni.hop', 'svg.ck polyline', '.kc .sakura']) assert.ok(css.includes(m), m);
  assert.ok(/@media \(prefers-reduced-motion:reduce\)\{\.prev-ok,\.kc \.sakura,\.petals\{display:none\}\}/.test(css), 'decorative motion hidden under reduced motion; .petals too, or five petals hang still above the ring');
});

t('sync token check: gist id / url rejected with a clear hint; real token shapes accepted', () => {
  const f = Core.tokenProblem;
  assert.match(f('b32f43bbff20d9d5059e40bcc57beaf4'), /gist/);
  assert.match(f('https://gist.github.com/zh0uquan/b32f43bbff20d9d5059e40bcc57beaf4'), /gist/);
  assert.equal(f('ghp_' + 'a'.repeat(36)), '');
  assert.equal(f('github_pat_' + 'A1_'.repeat(20)), '');
  assert.notEqual(f('hello'), '');
});

t('splash: once per app open (sessionStorage minna-splash-v1), ?splash to replay, off under reduced motion, tap/keys skip, transition at 2.2 s, removed by 2.9 s', () => {
  const head = html.slice(html.indexOf('<body>'), html.indexOf('<header'));
  assert.ok(/prefers-reduced-motion: reduce\)'\)\.matches\) return/.test(head));
  assert.ok(head.includes("sessionStorage.getItem('minna-splash-v1')") && head.includes("sessionStorage.setItem('minna-splash-v1', '1')"), 'once per app open');
  assert.ok(head.includes("m[i].content = '#007aff'") && head.includes('m[i].content = m[i].dataset.c'), 'theme-color blue during splash, restored after');
  assert.ok(head.includes("addEventListener('click', skip)") && head.includes('setTimeout(reveal, 2200)') && head.includes('setTimeout(end, 700)'));
  assert.ok(html.includes('@media (prefers-reduced-motion:reduce){.splashing .splash{display:none}}'));
  assert.ok(head.includes('みんな') && head.includes('の日本語') && head.includes('sp-seal'));
});

// ================= 专项（数字、时间、日期、量词）：design-drill-numbers-time.md =================
const numSrc = html.match(/<script id="num-core">([\s\S]*?)<\/script>/)[1];
const { NumCore: N, ZxCore: Z } = new Function('Core', numSrc + '\nreturn { NumCore, ZxCore };')(Core);
const zItems = Z.build(words);
const zTopic = k => zItems.filter(it => it.topic === k);

// 被固定表整副盖住、退出目录的老卡：用户学过的才以 legacy 卡回来
const LEGACY = ['n:gatsux', 'n:hix', 'n:nichi', 'n:jikanx', 'n:shux', 'n:kagetsux', 'n:kaiFx', 'n:kaix', 'n:x-ko', 'n:x-do'];
t('专项分组表: fixed table is canonical, old generic cards only fill gaps, no duplicate questions', () => {
  const { groups, items } = Z.reference(zItems), all = Object.values(groups).flat(), rows = all.flatMap(g => g.rows);
  assert.deepEqual(Object.keys(groups), Z.TOPICS.map(t => t.key));
  assert.deepEqual(Object.values(groups).map(gs => gs.map(g => g.name).join(' ')), [
    '0–10 十位 百位 千位 万与亿 中间有零 电话', '几百日元 几千日元 几万日元 末位是4',
    '整点 分钟 半点 时段 完整时刻', '几号 星期 月份 年份', '分钟 小时 天 周 月 年',
    '天 周 月 年 早晚 每天', '人数 年龄 个数 物品 动物 楼层 次数', '水果 蔬菜 肉鱼蛋 主食 饮料'
  ]);
  assert.deepEqual(groups.food.map(g => g.rows.length), [11, 14, 10, 2, 1], '牛乳 moved out of 主食 into 饮料');
  assert.equal(all.length, 44);
  assert.equal(rows.length, 507);
  // 分钟 19 张、2–10 日 9 张分别在两个专题里共用同一个 id
  assert.equal(new Set(rows.map(it => it.id)).size, rows.length - groups.clock[1].rows.length - 9);
  assert.deepEqual(groups.clock[1].rows.map(it => it.id), groups.dur[0].rows.map(it => it.id));
  assert.deepEqual(groups.dur[2].rows.slice(1, 10).map(it => it.id), groups.date[0].rows.slice(1, 10).map(it => it.id));
  assert.ok(groups.dur[2].rows.slice(1, 10).every((it, i) => it.wordId === groups.date[0].rows[i + 1].wordId), '2–10 号和 2–10 天共用单词进度');
  assert.equal(new Set(items.map(it => it.id)).size, items.length);
  assert.equal(items.length, 510, 'reference(base) without saved progress is the canonical catalogue');
  for (const id of LEGACY)
    assert.ok(!items.some(it => it.id === id), id + ' is fully covered by the fixed table');
  // 30 天题池里，同一个题面（读音 + 听写答案）只属于一个 id
  const seenQ = new Map();
  for (const it of items) for (let d = 0; d < Z.POOL; d++) {
    const q = Z.gen(it, 20500, d);
    assert.ok(it.hear !== 'type' || q.ans, it.id + ' is a 听写 card but has no answer');
    const a = q.ans, ansKey = !a ? '' : a.type === 'num' ? ['num', a.v, a.suf || '', a.pre || ''].join('|')
      : a.type === 'time' ? ['time', a.h, a.m, a.ap || ''].join('|')
      : a.type === 'digits' ? ['digits', a.v].join('|') : JSON.stringify(a);
    const sig = JSON.stringify([q.hearSpeech || q.speech || '', ansKey]);
    assert.ok(!seenQ.has(sig) || seenQ.get(sig) === it.id, seenQ.get(sig) + ' and ' + it.id + ' both ask ' + q.label);
    seenQ.set(sig, it.id);
  }
  for (const [key, gs] of Object.entries(groups)) {
    assert.equal(new Set(gs.map(g => g.key)).size, gs.length);
    for (const g of gs) {
      assert.equal(new Set(g.rows.map(it => it.id)).size, g.rows.length);
      for (const it of g.rows) {
        assert.equal(it.topic, key);
        assert.ok(items.some(card => card.id === it.id) && it.label && it.meaning, it.id);
        assert.match(it.speech, /^[\u3041-\u309f\u30a0-\u30ff]+$/, it.id);
        if (it.wordId) assert.equal(it.speech, it.word.reading, it.id);
        const q = Z.gen(it, 20500);
        assert.equal(q.label, it.label);
        assert.equal(q.speech, it.speech);
        assert.deepEqual(Z.gen(it, 20501, 'practice'), q, 'group drill keeps its displayed example');
        if (it.hear === 'pick') {
          assert.equal(q.pickArt.text, it.meaning);
          for (const pool of [g.rows.length >= 4 ? g.rows : items, items]) { // 同 UI：不到 4 张的小组从全部卡里取同类选项
            const opts = Z.options(it, pool, Math.random);
            assert.ok(opts.includes(it) && opts.length >= 2 && opts.length <= 4);
            assert.equal(new Set(opts.map(o => o.id)).size, opts.length);
            assert.equal(new Set(opts.map(o => o.word.base)).size, opts.length);
          }
        } else {
          const a = q.ans;
          assert.ok(Z.check(a, a.type === 'time' ? a.h + ':' + String(a.m).padStart(2, '0') : String(a.v), a.ap), it.id);
          assert.ok(!Z.check(a, '', a.ap), it.id);
        }
      }
    }
  }
});
t('专项分组表: relative order, month and date exceptions, durations, time, prices, counters', () => {
  const { groups: g } = Z.reference(zItems);
  const rel = g.rel[0].rows, dates = g.date[0].rows, days = g.dur[2].rows;
  assert.equal(rel.map(it => it.meaning).join(' '), '大前天 前天 昨天 今天 明天 后天 大后天');
  assert.equal(rel.map(it => it.speech).join(' '), 'さきおととい おととい きのう きょう あした あさって しあさって');
  assert.deepEqual(g.rel.flatMap(gr => gr.rows.filter(it => it.now).map(it => it.label)), ['今日', '今週', '今月', '今年']);
  assert.equal(dates.length, 31);
  assert.ok(dates.every((it, i) => it.label === (i + 1) + '日' && it.meaning === (i + 1) + '号'));
  assert.deepEqual([1, 14, 17, 19, 20, 24, 31].map(d => dates[d-1].speech), ['ついたち', 'じゅうよっか', 'じゅうしちにち', 'じゅうくにち', 'はつか', 'にじゅうよっか', 'さんじゅういちにち']);
  assert.equal(days[0].speech, 'いちにち');
  assert.notEqual(dates[0].id, days[0].id);
  assert.deepEqual([g.date[2], g.clock[0], g.dur[1]].map(gr => [4, 7, 9].map(i => gr.rows[i-1].speech)), [
    ['しがつ','しちがつ','くがつ'], ['よじ','しちじ','くじ'], ['よじかん','ななじかん','くじかん']
  ]);
  assert.equal(g.num[4].rows.find(it => it.label === '1,000万').speech, 'いっせんまん');
  assert.equal(g.num[6].rows[0].speech, 'ゼロさんのよんご');
  assert.ok(g.price[3].rows.every(it => it.special && it.speech.endsWith('よえん')));
  assert.equal(g.cnt[1].rows.at(-1).speech, 'はたち');
  const tenThings = Z.gen(g.cnt[2].rows[9], 20500);
  assert.deepEqual([tenThings.label, tenThings.speech, tenThings.ans.suf], ['十', 'とお', '']);
  assert.equal(g.cnt[3].rows.find(it => it.label === '鉛筆一本').speech, 'えんぴついっぽん');
  assert.equal(g.cnt[4].rows.find(it => it.label === '猫三匹').speech, 'ねこさんびき');
});
t('专项查表: each row plays its own word, only relative dates use the timeline, and 1日 links both ways', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  const { groups } = Z.reference(zItems);
  // 直接跑页面的静态渲染函数；图标和学习进度不需要浏览器。
  const render = new Function('zxGroups', 'ZxCore', 'zGroup', 'zDate', [
    ui.match(/^  const esc = .*$/m)[0],
    ui.match(/^  const zCalendar = .*$/m)[0],
    ...ui.match(/^  function z(?:Rows|Dates|Compare)\(\) \{[\s\S]*?^  \}/gm),
    'const zRec = () => ({}), zDots = () => "", icon = () => "";',
    'return { rows: zRows(), grid: zCalendar() ? zDates() : "", compare: zCompare() };'
  ].join('\n')).bind(null, groups, Z);
  for (const g of Object.values(groups).flat()) {
    const { rows } = render(g, -1);
    const buttons = [...rows.matchAll(/data-act="zrow" data-i="(\d+)"[^>]*>([\s\S]*?)<\/button>/g)];
    assert.equal(buttons.length, g.rows.length);
    for (const [i, [, index, body]] of buttons.entries()) {
      assert.equal(+index, i);
      assert.ok(body.includes(g.rows[i].speech) && body.includes(g.rows[i].meaning), g.rows[i].id);
    }
    assert.equal(rows.includes('class="zpoint"'), g.rows.some(it => it.now));
  }
  const date = render(groups.date[0], 13), days = render(groups.dur.find(g => g.key === 'days'), -1);
  assert.equal((date.rows.match(/data-act="zrow"/g) || []).length, 1);
  assert.match(date.rows, /data-i="13".*じゅうよっか/);
  assert.match(date.grid, /data-i="13" aria-label="14号" aria-pressed="true"/);
  assert.match(date.compare, /data-topic="dur" data-group="days".*ついたち.*いちにち/);
  assert.match(days.compare, /data-topic="date" data-group="day".*ついたち.*いちにち/);
});

t('专项分组表: continue in group, shared word progress, backup, and no double review for minutes', () => {
  const { groups, items, byTopic } = Z.reference(zItems);
  const day = 20500, st = Core.blankState(), zx = Core.blankZx(), dates = groups.date[0].rows;
  const seen = [];
  for (const n of [12, 12, 7]) {
    const q = Z.queue(dates, st, zx, day);
    assert.equal(q.list.length, n);
    for (const c of q.list) {
      seen.push(c.w.id);
      Z.apply(c.w, 'read', true, st, zx, day, 3000);
    }
  }
  assert.deepEqual(seen, dates.map(it => it.id));
  assert.equal(Z.queue(dates, st, zx, day).list.length, 0);
  assert.ok(st.cards[dates[0].wordId].jazh);
  assert.equal(Z.stats(groups.dur[2].rows.slice(0, 1), st, zx).started, 0, '1号 and 1天 have separate progress');
  assert.equal(Z.stats(groups.dur[2].rows.slice(1, 2), st, zx).started, 1, '2号 and 2天 share one progress');
  const min = groups.dur[0].rows.at(-1), extra = groups.rel[0].rows[0];
  for (const it of [min, extra]) assert.equal(Z.apply(it, 'read', true, st, zx, day, 3000), 'zx');
  const saved = Core.sanitizeZx(JSON.parse(JSON.stringify(zx)));
  assert.equal(Z.stats(groups.clock[1].rows, st, saved).started, 1);
  for (const key of ['clock', 'dur']) {
    assert.ok(byTopic[key].every(it => it.topic === key));
    assert.equal(byTopic[key].filter(it => it.id === min.id).length, 1);
  }
  assert.equal(Z.stats(byTopic.clock, st, saved).started, 1);
  assert.equal(Z.stats(byTopic.dur, st, saved).started, 10, '分钟 1 张 + 日期学过的 2–10 日 9 张，共用进度');
  const due = Z.due(items, st, saved, day + 1, 'hear');
  assert.equal(due.filter(c => c.w.id === min.id).length, 1);
  assert.ok(due.some(c => c.w.id === extra.id));
  assert.deepEqual(st.newLog, Core.blankState().newLog);
});
t('专项 legacy cards: a card the fixed table covers comes back (once, legacy) when the user has a saved record, with valid dates', () => {
  const plain = Z.reference(zItems);
  const zx = Core.blankZx();
  zx.cards['n:hix'] = { read: { box: 3, due: 20510, ok: 2, ng: 0, lastOk: true, t: 1 } };
  zx.cards['n:x-do'] = { read: { box: 1, due: 20501, ok: 0, ng: 1, lastOk: false, t: 1 } };
  const { items, byTopic } = Z.reference(zItems, Core.sanitizeZx(JSON.parse(JSON.stringify(zx))));
  assert.equal(items.length, plain.items.length + 2, 'only the two saved legacy cards are added');
  assert.equal(new Set(items.map(it => it.id)).size, items.length, 'no duplicate id');
  for (const id of ['n:hix', 'n:x-do']) {
    const it = items.find(c => c.id === id);
    assert.ok(it && it.legacy, id + ' is back as legacy: pass the saved zx to ZxCore.reference(base, saved)');
    assert.equal(byTopic[it.topic].filter(c => c.id === id).length, 1, id + ' listed once in its topic');
    assert.ok(Z.stats([it], Core.blankState(), zx).started === 1, id + ' keeps its progress');
  }
  assert.ok(LEGACY.filter(id => !['n:hix', 'n:x-do'].includes(id)).every(id => !items.some(c => c.id === id)), 'unsaved legacy cards stay out');
  assert.ok(Z.reference(zItems, Core.blankZx()).items.length === plain.items.length && Z.reference(zItems, null).items.length === plain.items.length);
  // n:hix 以前会出 4月31日、6月31日
  const hix = zItems.find(it => it.id === 'n:hix');
  for (let d = 0; d < 400; d++) {
    const q = Z.gen(hix, 20000 + d, d % 2 ? 'p3' : ''), [mo, day] = q.label.match(/\d+/g).map(Number);
    assert.ok(day <= new Date(2001, mo, 0).getDate(), 'n:hix asks for ' + q.label + ', a day that month does not have');
    if (hix.hear === 'type') assert.ok(q.ans, 'n:hix 听写 needs an answer');
  }
  for (const it of items) if (it.hear === 'type') for (let v = 0; v < Z.POOL; v++) assert.ok(Z.gen(it, 20500, v).ans, it.id + ' is a 听写 card but has no answer');
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('ZxCore.reference(ZxCore.build(vocabWords), zx)'), 'the app passes saved 专项 progress to reference()');
});
console.log('\n专项: ' + Z.reference(zItems).items.length + ' canonical cards (' + zItems.length + ' in the lesson catalogue), ' + zItems.filter(i => i.wordId).length + ' shared with the word list');

t('reading algorithm: the 104 cases of design doc §5.4 (numbers, counters, dates, times, phone, parsing, seeded rng, range)', () => {
  let cases = 0;
  const eq = (got, want, label) => { cases++; assert.equal(Array.isArray(got) ? got.join('|') : got, want, label); };
  const R = [[0, 'ゼロ'], [4, 'よん'], [7, 'なな'], [9, 'きゅう'], [10, 'じゅう'], [11, 'じゅういち'], [14, 'じゅうよん'], [40, 'よんじゅう'], [70, 'ななじゅう'], [99, 'きゅうじゅうきゅう'],
    [100, 'ひゃく'], [105, 'ひゃくご'], [300, 'さんびゃく'], [400, 'よんひゃく'], [600, 'ろっぴゃく'], [800, 'はっぴゃく'], [900, 'きゅうひゃく'],
    [1000, 'せん'], [2008, 'にせんはち'], [3000, 'さんぜん'], [8000, 'はっせん'], [9000, 'きゅうせん'], [3800, 'さんぜんはっぴゃく'],
    [10000, 'いちまん'], [38000, 'さんまんはっせん'], [100000, 'じゅうまん'], [1000000, 'ひゃくまん'], [10000000, 'いっせんまん'], [18000000, 'いっせんはっぴゃくまん'],
    [100000000, 'いちおく'], [120000000, 'いちおくにせんまん'], [2026, 'にせんにじゅうろく'], [10005, 'いちまんご'], [600600, 'ろくじゅうまんろっぴゃく']];
  for (const [x, w] of R) eq(N.readNum(x), w, 'readNum ' + x);
  const K = [[[4, 'ji'], 'よじ'], [[7, 'ji'], 'しちじ|ななじ'], [[9, 'ji'], 'くじ'], [[14, 'ji'], 'じゅうよじ'], [[24, 'ji'], 'にじゅうよじ'], [[20, 'ji'], 'にじゅうじ'],
    [[1, 'fun'], 'いっぷん'], [[3, 'fun'], 'さんぷん'], [[4, 'fun'], 'よんぷん'], [[10, 'fun'], 'じゅっぷん|じっぷん'], [[20, 'fun'], 'にじゅっぷん|にじっぷん'], [[45, 'fun'], 'よんじゅうごふん'], [[58, 'fun'], 'ごじゅうはっぷん|ごじゅうはちふん'],
    [[4, 'jikan'], 'よじかん'], [[9, 'jikan'], 'くじかん'], [[1, 'shu'], 'いっしゅうかん'], [[8, 'shu'], 'はっしゅうかん'], [[6, 'kagetsu'], 'ろっかげつ'], [[10, 'kagetsu'], 'じゅっかげつ|じっかげつ'],
    [[4, 'nen'], 'よねん'], [[2014, 'nen'], 'にせんじゅうよねん'], [[2026, 'nen'], 'にせんにじゅうろくねん'], [[2000, 'nen'], 'にせんねん'],
    [[1, 'nin'], 'ひとり'], [[2, 'nin'], 'ふたり'], [[4, 'nin'], 'よにん'], [[11, 'nin'], 'じゅういちにん'], [[22, 'nin'], 'にじゅうににん'], [[20, 'nin'], 'にじゅうにん'],
    [[4, 'dai'], 'よんだい'], [[3, 'mai'], 'さんまい'], [[1, 'kai'], 'いっかい'], [[3, 'kaiF'], 'さんがい|さんかい'], [[6, 'kai'], 'ろっかい'],
    [[1, 'sai'], 'いっさい'], [[8, 'sai'], 'はっさい'], [[20, 'sai'], 'はたち|にじゅっさい'], [[21, 'sai'], 'にじゅういっさい'],
    [[4, 'en'], 'よえん'], [[14, 'en'], 'じゅうよえん'], [[104, 'en'], 'ひゃくよえん'], [[3800, 'en'], 'さんぜんはっぴゃくえん'], [[100, 'en'], 'ひゃくえん'], [[10000, 'en'], 'いちまんえん'],
    [[4, 'tsu'], 'よっつ'], [[10, 'tsu'], 'とお'], [[11, 'tsu'], 'じゅういち']];
  for (const [[x, k], w] of K) eq(N.count(x, k), w, 'count ' + x + k);
  eq(N.gatsu(4), 'しがつ', '4月'); eq(N.gatsu(7), 'しちがつ', '7月'); eq(N.gatsu(9), 'くがつ', '9月');
  eq(N.hi(1), 'ついたち', '1日'); eq(N.hi(8), 'ようか', '8日'); eq(N.hi(14), 'じゅうよっか', '14日'); eq(N.hi(20), 'はつか', '20日'); eq(N.hi(24), 'にじゅうよっか', '24日'); eq(N.hi(19), 'じゅうくにち', '19日');
  eq(N.nichikan(1), 'いちにち', '1日間'); eq(N.nichikan(3), 'みっか', '3日間');
  eq(N.time(4, 40, 'pm'), 'ごごよじよんじゅっぷん|ごごよじよんじっぷん', '午後4:40');
  eq(N.time(9, 30, 'am'), 'ごぜんくじはん|ごぜんくじさんじゅっぷん|ごぜんくじさんじっぷん', '午前9:30');
  eq(N.time(7, 0, null), 'しちじ|ななじ', '7:00');
  eq(N.phone('03-3292-6521'), 'ゼロさんのさんにきゅうにのろくごにいち', 'phone');
  eq(N.youbi(3), 'すいようび', '水曜日');
  eq(JSON.stringify(N.parseTime('840')), '{"h":8,"m":40}', 'parse 840'); eq(JSON.stringify(N.parseTime('8:40')), '{"h":8,"m":40}', 'parse 8:40');
  eq(JSON.stringify(N.parseTime('１２：０５')), '{"h":12,"m":5}', 'parse fullwidth'); eq(JSON.stringify(N.parseTime('9時半')), '{"h":9,"m":30}', 'parse 半');
  eq(N.normDigits('３,８００円'), '3800', 'norm');
  const r1 = N.rng('L3|en|3d|20700'), r2 = N.rng('L3|en|3d|20700'); eq(String(r1() === r2()), 'true', 'rng repeatable');
  let threw = 0; try { N.readNum(1e12); } catch { threw = 1; } eq(String(threw), '1', 'range');
  assert.equal(cases, 104);
});
t('专项 catalogue: 8 topics in the agreed order, card count per topic, ids unique, every card generates valid kana for 60 days', () => {
  assert.deepEqual(Z.TOPICS.map(x => x.name), ['数字', '价格', '时刻', '日期', '时间长短', '相对时间', '量词', '食物']);
  const per = {}; for (const it of zItems) per[it.topic] = (per[it.topic] || 0) + 1;
  assert.deepEqual(per, { num: 31, price: 4, clock: 20, date: 27, dur: 18, rel: 23, cnt: 44, food: 38 });
  assert.equal(zItems.length, 205);
  assert.equal(new Set(zItems.map(i => i.id)).size, 205);
  assert.ok(zItems.every(i => i.wordId || /^n:[\w-]+$/.test(i.id)), 'rule cards use n: ids');
  for (const it of zItems) for (let d = 0; d < 60; d++) {
    const q = Z.gen(it, 20000 + d), rd = q.segs.map(x => x[0]).join('');
    assert.match(rd, /^[\u3041-\u309f\u30a0-\u30ff]+$/, it.id + ' ' + rd);
    assert.ok(q.speech && !/undefined|NaN/.test(rd + q.speech + JSON.stringify(q.rule) + q.label), it.id);
    if (it.hear === 'type') assert.ok(q.ans && Z.check(q.ans, q.ans.type === 'num' ? String(q.ans.v) : q.ans.type === 'digits' ? q.ans.v : q.ans.h + ':' + String(q.ans.m).padStart(2, '0'), q.ans.ap), it.id + ' answer self-check');
    else assert.ok(it.group && q.pickArt, it.id + ' has a pick prompt');
  }
  assert.deepEqual(Z.gen(zItems.find(i => i.id === 'n:p4'), 20500), Z.gen(zItems.find(i => i.id === 'n:p4'), 20500), 'same card + same day = same question');
  const q = Z.gen(zItems.find(i => i.id === 'n:ampm'), 20500);
  assert.ok(/^(ごぜん|ごご)/.test(q.speech) && q.ans.ap, 'clock: 12-hour + 午前/午後 only');
  assert.ok(zItems.filter(i => i.topic === 'date').every(i => !/令和|れいわ/.test(JSON.stringify(Z.gen(i, 20500)))), 'Western calendar only');
});
t('专项 shared records: word-list items reuse the word id (relative time, dates, weekdays, つ, 一人/二人, 二十歳, 百/千, 半, 午前/午後…); learning in either tab updates the same record', () => {
  const shared = zItems.filter(i => i.wordId);
  assert.equal(shared.length, 73);
  assert.ok(zTopic('rel').every(i => i.wordId), 'all 相对时间 items are words');
  for (const it of shared) { assert.ok(words.some(w => w.id === it.wordId && w.lesson === it.L), it.wordId); assert.equal(it.id, it.wordId); }
  const ids = shared.map(i => i.wordId);
  for (const id of ['4|おととい|おととい', '4|今日|きょう', '4|毎晩|まいばん', '5|先週|せんしゅう', '5|再来週|さらいしゅう', '5|再来月|さらいげつ', '5|おととし|おととし', '5|再来年|さらいねん', '5|14日|じゅうよっか', '4|水曜日|すいようび',
    '11|一つ|ひとつ', '11|十|とお', '11|一人|ひとり', '11|二人|ふたり', '11|二十歳|はたち', '3|百|ひゃく', '3|千|せん', '4|半|はん', '4|午前|ごぜん', '4|夜|よる']) assert.ok(ids.includes(id), id);
  const st = Core.blankState(), zx = Core.blankZx(), sen = zItems.find(i => i.wordId === '5|先週|せんしゅう');
  Core.applyAnswer(st, words.find(w => w.id === '5|先週|せんしゅう'), 'jazh', true, 300, 111); // 在「单词」学
  assert.equal(Z.recOf(sen, st, zx).read.box, 2, 'learned in 单词 → learned in 专项');
  assert.equal(Z.level(Z.recOf(sen, st, zx)), 1, 'shared word: same level as in 单词 (lowest skill)');
  assert.equal(Z.level(Z.recOf(sen, st, zx)), Core.level(st.cards['5|先週|せんしゅう']));
  const kon = zItems.find(i => i.wordId === '5|今週|こんしゅう');
  assert.equal(Z.apply(kon, 'read', true, st, zx, 301, 222), 'words'); // 在「专项」学
  assert.deepEqual([st.cards['5|今週|こんしゅう'].jazh.box, st.cards['5|今週|こんしゅう'].jazh.t, st.cards['5|今週|こんしゅう'].zhja.t], [2, 222, 0], '→ same word record, second skill opens next day');
  Z.apply(kon, 'hear', true, st, zx, 302, 333); assert.equal(st.cards['5|今週|こんしゅう'].zhja.box, 2, 'hear/pick = 中→日 of the word');
  assert.deepEqual(Object.keys(zx.cards), [], 'no duplicate record in minna-zx-v1');
  assert.deepEqual(st.newLog.ids, ['5|先週|せんしゅう'], '专项 does not use up the 单词 daily new-word quota');
  // 规则卡：自己的记录，认读答对后次日开放听写
  const p4 = zItems.find(i => i.id === 'n:p4');
  assert.equal(Z.apply(p4, 'read', true, st, zx, 400, 9), 'zx');
  assert.deepEqual([zx.cards['n:p4'].read.box, zx.cards['n:p4'].hear.box, zx.cards['n:p4'].hear.due, zx.cards['n:p4'].hear.t], [2, 1, 401, 0]);
  assert.deepEqual(Z.due([p4], st, zx, 401).map(d => d.dir), ['hear']);
  assert.equal(Z.level(zx.cards['n:p4']), 1, 'rule card level = lower of read and hear'); assert.ok(!Z.isMastered({ read: { box: 5, lastOk: true }, hear: { box: 4, lastOk: true } }));
  assert.ok(Z.isMastered({ read: { box: 5, lastOk: true }, hear: { box: 5, lastOk: true } }));
  assert.ok(!st.cards['n:p4'], 'rule cards never written into word progress');
});
t('专项: no locks, no order, no daily new-card cap — any topic and lesson starts at once; sessions of 12 keep coming the same day', () => {
  assert.ok(!/unlock|highWater|PER_DAY|locked/.test(numSrc), 'no unlock / cap code in 专项');
  const st = Core.blankState(), zx = Core.blankZx(), day = 500;
  for (const tp of Z.TOPICS) {
    const all = zTopic(tp.key);
    for (const L of [0, ...new Set(all.map(i => i.L))]) {
      const scope = L ? all.filter(i => i.L === L) : all, q = Z.queue(scope, st, zx, day);
      assert.equal(q.list.length, Math.min(Z.SESSION, scope.length), tp.name + ' L' + L);
      assert.ok(q.list.every(c => c.isNew && c.dir === 'read'));
    }
  }
  const cnt = zTopic('cnt');
  for (let round = 0; round < 3; round++) {
    const q = Z.queue(cnt, st, zx, day);
    assert.equal(q.list.length, Z.SESSION, 'round ' + round);
    for (const c of q.list) Z.apply(c.w, 'read', true, st, zx, day);
  }
  assert.equal(Z.stats(cnt, st, zx).started, 36, '36 new cards on one day');
  assert.equal(Z.queue(zItems, st, zx, day, undefined, true).list.length, 0, 'review button = due cards only');
  assert.equal(Z.queue(cnt, st, zx, day + 1, 'hear').list.length, 12, 'hear opens the next day');
});
t('专项 量词: lesson order, the extra L11 counters (冊 個 本 杯 匹 頭 羽 足 度) at the end, with sound changes', () => {
  const c = zTopic('cnt');
  assert.deepEqual(c.slice(-9).map(i => i.id), ['n:x-satsu', 'n:x-ko', 'n:x-hon', 'n:x-hai', 'n:x-hiki', 'n:x-tou', 'n:x-wa', 'n:x-soku', 'n:x-do']);
  assert.ok(c.slice(0, -9).every(i => !i.id.startsWith('n:x-')));
  assert.deepEqual([1, 3, 6, 8, 10].map(n => N.count(n, 'hon')[0]), ['いっぽん', 'さんぼん', 'ろっぽん', 'はっぽん', 'じゅっぽん']);
  assert.deepEqual([1, 3, 6].map(n => N.count(n, 'hai')[0]).concat([1, 3, 6].map(n => N.count(n, 'hiki')[0])), ['いっぱい', 'さんばい', 'ろっぱい', 'いっぴき', 'さんびき', 'ろっぴき']);
  assert.equal(N.count(21, 'hon')[0], 'にじゅういっぽん');
});
t('专项 dictation check: digits with commas / full width, 840 / 8:40 / 9時半, 午前午後 choice or 24-hour input, phone digits', () => {
  assert.ok(Z.check({ type: 'num', v: 3800, suf: '円' }, '３,８００円'));
  assert.ok(Z.check({ type: 'num', v: 3800 }, '3800') && !Z.check({ type: 'num', v: 3800 }, '3600') && !Z.check({ type: 'num', v: 0 }, ''));
  const tm = { type: 'time', h: 8, m: 40, ap: null };
  assert.ok(Z.check(tm, '840') && Z.check(tm, '8:40') && Z.check(tm, '8時40分') && !Z.check(tm, '850'));
  assert.ok(Z.check({ type: 'time', h: 9, m: 30, ap: null }, '9時半'));
  const pm = { type: 'time', h: 4, m: 40, ap: 'pm' };
  assert.ok(Z.check(pm, '440', 'pm') && !Z.check(pm, '440', 'am') && !Z.check(pm, '440', null) && Z.check(pm, '1640') && !Z.check({ type: 'time', h: 4, m: 40, ap: 'am' }, '1640'));
  assert.ok(Z.check({ type: 'time', h: 12, m: 5, ap: null }, '1205'));
  assert.ok(Z.check({ type: 'digits', v: '0312345678' }, '03-1234-5678') && !Z.check({ type: 'digits', v: '0312345678' }, '0312345679'));
});
t('专项 sync: minna-zx-v1 merges per card by newer t (tie keeps local), resets drop older records, old payloads without zx still import and keep local 专项 progress', () => {
  assert.equal(Z.KEY, 'minna-zx-v1');
  assert.throws(() => Core.sanitizeZx({}));
  const s = Core.sanitizeZx({ cards: { 'n:p4': { read: rec(3, 10) }, 'n:bad id': { read: rec(2, 1) }, '5|先週|せんしゅう': { read: rec(2, 1) }, 'n:p3': { read: rec(9, 1) } }, resetAt: 5 });
  assert.deepEqual([Object.keys(s.cards), s.resetAt], [['n:p4'], 5]);
  const L = Core.sanitizeZx({ cards: { 'n:a': { read: rec(3, 200), hear: rec(1, 100) }, 'n:b': { read: rec(2, 50) }, 'n:l': { read: rec(1, 5) } } });
  const R = Core.sanitizeZx({ cards: { 'n:a': { read: rec(1, 150), hear: rec(4, 300) }, 'n:b': { read: rec(5, 50) }, 'n:r': { hear: rec(2, 7) } } });
  const m = Core.mergeZx(L, R);
  assert.deepEqual([m.cards['n:a'].read.box, m.cards['n:a'].hear.box, m.cards['n:b'].read.box], [3, 4, 2]);
  assert.deepEqual(Object.keys(m.cards).sort(), ['n:a', 'n:b', 'n:l', 'n:r']);
  assert.deepEqual(Core.sanitizeZx(m), m);
  const reset = Object.assign(Core.blankZx(), { resetAt: 160 });
  assert.deepEqual(Object.keys(Core.mergeZx(reset, L).cards), ['n:a'], 'only records studied after the reset survive');
  assert.deepEqual(Object.keys(Core.mergeZx(reset, L).cards['n:a']), ['read'], 'older skill dropped');
  assert.equal(Core.mergeZx(L, reset).resetAt, 160);
  // 云端是旧数据（没有 zx）：本机专项进度保留；两边都有时按卡合并
  const base = { state: Core.blankState(), kana: K.blankState(), custom: [] };
  const old = K.parseBackup({ app: 'minna-srs', exported: 'x', state: Core.blankState(), kana: K.blankState(), custom: [] }, K.blankState(), [], undefined);
  assert.deepEqual([old.hasZx, old.zx], [false, undefined]);
  const mb = K.mergeBackup(Object.assign({ zx: L }, base), old);
  assert.deepEqual(Object.keys(mb), ['state', 'kana', 'custom', 'zx']); assert.deepEqual(mb.zx.cards, L.cards);
  assert.deepEqual(Object.keys(K.mergeBackup(base, base)), ['state', 'kana', 'custom'], 'no zx on either side → no zx key');
  const file = JSON.parse(JSON.stringify(K.buildBackup(Core.blankState(), K.blankState(), 'now', [], m)));
  assert.deepEqual(Object.keys(file), ['app', 'exported', 'state', 'kana', 'custom', 'zx']);
  const back = K.parseBackup(file, K.blankState(), [], Core.blankZx());
  assert.ok(back.hasZx); assert.deepEqual(back.zx, m);
  assert.deepEqual(K.mergeBackup(Object.assign({ zx: L }, base), Object.assign({ zx: R }, base)).zx, m);
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('const bundle = () => ({ state, kana, custom, zx })') && ui.includes('b.zx)'), 'zx in the synced payload');
  assert.ok(/zreset[\s\S]{0,400}zx\.resetAt = Date\.now\(\)/.test(ui) && ui.includes('重置专项进度'), 'settings reset uses resetAt');
});
t('专项 tokens: --num-* and the --nlv1–5 ramp in all four appearance blocks; tab-zx tint; level 5 ≥3:1 against the cell background (yellow→orange ramp: low levels are light by design, the filled-dot count shows the level)', () => {
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  const blocks = [css.match(/^:root\{color-scheme:light dark;([\s\S]*?)\}\n/m)[1], css.match(/@media \(prefers-color-scheme:dark\)\{:root\{([\s\S]*?)\}\}/)[1],
    css.match(/@media \(prefers-contrast:more\)\{:root\{([\s\S]*?)\}\}/)[1], css.match(/@media \(prefers-contrast:more\) and \(prefers-color-scheme:dark\)\{:root\{([\s\S]*?)\}\}/)[1]];
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]), ratio = (a, b) => { const x = lum(hex(a)), y = lum(hex(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  blocks.forEach((b, i) => {
    for (const k of ['--num', '--num-fill', '--num-text', '--num-bg', '--nlv1', '--nlv2', '--nlv3', '--nlv4', '--nlv5']) assert.match(b, new RegExp(k + ':(#[0-9a-f]{6}|rgba\\([^)]*\\))[;}\\s]', 'i'), i + ' ' + k);
    const cell = i % 2 ? '#1c1c1e' : '#ffffff';
    assert.ok(ratio(b.match(/--nlv5:(#[0-9a-f]{6})/)[1], cell) >= 3, 'block ' + i + ' level 5');
    assert.equal(new Set([1, 2, 3, 4, 5].map(lv => b.match(new RegExp('--nlv' + lv + ':(#[0-9a-f]{6})'))[1])).size, 5, 'block ' + i + ' five distinct levels');
    assert.ok(ratio('#000000', b.match(/--num-fill:(#[0-9a-f]{6})/)[1]) >= 4.5, 'black (--on-num) on --num-fill');
  });
  assert.ok(css.includes('body.tab-zx{--on-tint:var(--on-num);--tint:var(--num);') && blocks[0].includes('--on-num:#000;') && css.includes('--lv5:var(--nlv5)'), 'tab-zx maps tint and level ramp');
  assert.ok(!/--(warn|num)[\w-]*:var\(--(warn|num)/.test(css), 'yellow tab tint kept separate from the warning colour (no token borrows the other)');
  assert.notEqual(blocks[0].match(/--num-text:(#[0-9a-f]{6})/)[1], blocks[0].match(/--warn-text:(#[0-9a-f]{6})/)[1]);
});
t('专项 UI wiring: third tab remembered in minna-tab, topic picker, rule cards and words in one byId, vocab gained 4 lesson-5 words', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes("t === 'kana' || t === 'zx'") && ui.includes('data-tab="zx"') && ui.includes("'tab-zx'"));
  assert.ok(ui.includes('id="ztopicsel"') && ui.includes("ZxCore.build(vocabWords)"));
  for (const raw of ['おととし：前年', '再来週（さらいしゅう）：下下周', '再来月（さらいげつ）：下下个月', '再来年（さらいねん）：后年']) assert.equal(find(5, raw).lesson, 5);
  const l5 = words.filter(w => w.lesson === 5).map(w => w.base), i = l5.indexOf('来年');
  assert.deepEqual(l5.slice(i, i + 5), ['来年', 'おととし', '再来週', '再来月', '再来年'], 'placed right after 来年');
});
t('专项 recordings: each card draws from POOL fixed numbers, tools/zx-voice lists every line, clips.json files exist', () => {
  const p5 = zItems.find(it => it.id === 'n:p5');
  const labels = new Set(Array.from({ length: 400 }, (_, d) => Z.gen(p5, 20000 + d).label));
  assert.ok(labels.size > 1 && labels.size <= Z.POOL, 'p5 uses at most POOL prices');
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes("fetch('audio/zx/clips.json')") && ui.includes("'audio/zx/' + made"));
  const listed = new Set(zxSpeeches().speeches), { items } = Z.reference(zItems);
  const synth = JSON.parse(html.match(/const syntheticWords = new Set\((\[.*?\])\);/)[1]);
  for (const w of words.filter(w => synth.includes(w.id))) assert.ok(listed.has(w.speech), 'tools/zx-voice/list.mjs misses synthetic word ' + w.id);
  for (const w of words) { const e = Core.exampleOf(w); if (e) assert.ok(listed.has(e.jp), 'tools/zx-voice/list.mjs misses example ' + e.jp); }
  for (const it of K.ITEMS) assert.ok(listed.has(K.toKata(it.speech)), 'tools/zx-voice/list.mjs misses kana ' + it.kana);
  assert.ok(ui.includes('zxClips[KanaCore.toKata(it.speech)]') && ui.includes('(!stem || syntheticWords.has(w.id)) && zxClips[w.speech]') && ui.includes('say({ speech: Core.exampleOf'), 'kana, synthetic words and examples play the cloned voice when it exists');
  for (const it of items) for (let d = 0; d < 60; d++) for (const salt of ['', 'p3']) {
    const q = Z.gen(it, 20000 + d, salt);
    assert.ok(listed.has(q.speech) && (!q.hearSpeech || listed.has(q.hearSpeech)), it.id);
  }
  const file = path.join(dir, 'audio/zx/clips.json');
  if (!fs.existsSync(file)) return;
  for (const [speech, stem] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
    assert.ok(listed.has(speech), speech + ' has a clip but nothing plays it: rerun tools/zx-voice/run.sh');
    assert.equal(stem, createHash('sha1').update(speech).digest('hex').slice(0, 10));
    for (const g of ['m', 'w']) assert(fs.statSync(path.join(dir, 'audio/zx', stem + '-' + g + '.mp3')).size > 500, speech);
  }
});

t('docs name only files that exist (a stale pointer sends the next agent the wrong way)', () => {
  const generated = new Set(['audio/zx/clips.json']); // tools/zx-voice/run.sh writes it on the GPU PC
  for (const f of ['AGENTS.md', 'DESIGN.md', 'README.md']) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const [, p] of text.matchAll(/`([\w./-]+\.(?:md|mjs|js|sh|json|html|py|webmanifest))`/g)) {
      const top = p.split('/')[0];
      if (generated.has(p) || (p.includes('/') && !fs.existsSync(path.join(dir, top)))) continue; // other repos: raw/, skills/
      assert.ok(fs.existsSync(path.join(dir, p)), f + ' names missing file ' + p);
    }
  }
});

t('saved card ids never disappear (tests/shipped-ids.txt); run node selfcheck.mjs --write-ids to record new ones', () => {
  const file = path.join(dir, 'tests/shipped-ids.txt');
  const now = [...words.map(w => 'w ' + w.id), ...K.ITEMS.map(it => 'k ' + it.id), ...Z.reference(Z.build(words)).items.filter(it => !it.wordId).map(it => 'z ' + it.id)]; // 目录里真正出现的卡：从目录掉出去的卡也会被抓到
  const shipped = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  if (process.argv.includes('--write-ids')) fs.writeFileSync(file, [...new Set([...shipped, ...now])].join('\n') + '\n');
  const have = new Set(now), saved = new Set(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean));
  const gone = [...saved].filter(id => !have.has(id)), fresh = now.filter(id => !saved.has(id));
  assert.deepEqual(gone, [], 'these ids are gone, so users lose their progress. Restore the line, or if the owner agreed, delete them from tests/shipped-ids.txt');
  assert.deepEqual(fresh, [], 'new ids are not frozen yet: run node selfcheck.mjs --write-ids');
});
t('Safari and motion guards: no native <ruby>, every precached file exists, one global reduced-motion off switch', () => {
  assert.ok(!/<ruby[\s>]/.test(html.replace(/\/\*[\s\S]*?\*\//g, '')), 'native <ruby> mispositions readings on iOS Safari: use <span class="rb"> / <span class="rt">');
  const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  for (const f of JSON.parse(sw.match(/const PRECACHE = (\[.*?\]);/)[1].replace(/'/g, '"')))
    assert.ok(f === './' || fs.existsSync(path.join(dir, f)), 'sw.js precaches missing ' + f + ': remove it from PRECACHE or add the file, then bump SHELL');
  assert.ok(html.includes('@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}'), 'keep the global reduced-motion rule; animations play only when the user allows motion');
});
t('examples: every word with an example has it in ownExamples, containing the word; shown on the study card and listening result, not in the word list', () => {
  const ids = new Map(words.map(w => [w.id, w]));
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes("esc(q.w.meaning) + '</div>' + sampleHTML(q.w)"), 'listening result shows the example');
  assert.ok(!/const listRow = [^\n]*(sampleHTML|exampleOf)/.test(ui), 'the word list shows no examples (owner rule)');
  assert.ok(!/Tatoeba/.test(html), 'no special-cased example source: ownExamples is the only one for lesson 2+');
  assert.ok(Core.ownExamples.size > 1800, 'ownExamples covers the words without another example: ' + Core.ownExamples.size);
  for (const [id, e] of Core.ownExamples) {
    const w = ids.get(id);
    assert.ok(w, 'ownExamples key ' + id + ' is not a word id');
    const stem = /ます$/.test(w.base) && w.base.slice(0, -2) + 'て'; // 存じます → 存じております
    assert.ok(e.jp.includes(w.base) || e.jp.includes(w.reading.split('／')[0]) || (stem && e.jp.includes(stem)), id + ': the sentence must contain the word');
    assert.ok(e.zh && e.jp.length <= 32, id);
  }
  assert.equal(Core.ownExamples.get('50|存じます|ぞんじます').jp, 'そのことはよく存じております。', '「よく存じます」 sounds unnatural; the humble form is 存じております');
});
t('word list rows open the word card (chevron shown, 朗读 still plays), card has tools and example, one back only', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('data-act="wcard"'), 'listRow opens the word card');
  assert.ok(ui.includes('class="i chev"'), 'rows show the chevron');
  const fn = ui.slice(ui.indexOf('function wordCard'), ui.indexOf('function wordCard') + 900);
  assert.ok(fn.includes('sampleHTML(w)') && fn.includes("back: 'wlist'") && !fn.includes('>返回</button>'), 'word card: tools + example, back via toolbar only');
  assert.ok(fn.includes('sampleHTML(w) + copyHTML(w)'), 'word card has the 抄写 box after the example, or its 抄写 button opens nothing');
  // 行内的写法和意思是一个按钮，键盘能 Tab 到；朗读按钮是兄弟元素，不嵌套
  const row = ui.match(/^  const listRow = [^\n]*\n[^\n]*/m)[0];
  assert.ok(row.includes('<button class="w" data-act="wcard" data-id="') && /<\/span><\/button>' \+\s*\(tail \|\| ''\) \+ sayIcon/.test(row), 'listRow: .w is a button (keyboard reachable), 朗读 stays a sibling');
  assert.ok(/\.list button\.w\{[^}]*background:none[^}]*\}/.test(html), 'the row button looks like plain text');
  assert.ok(/wcard: d => \{[^\n]*sheet\.close\(\); tab = 'vocab'; wordCard\(w\)/.test(ui), 'opening a word from 假名/专项 closes the sheet and switches to the 单词 tab first');
  assert.ok(html.includes('body.sub .stats:not(:has(.ztools)){display:none}'), '专项 detail keeps its 连播/显示 toolbar (#top is .stats)');
  assert.ok(ui.includes('点一行看词卡（例句、发音，不计进度）。'), 'list hint says what a row does');
});
t('offline audio: the download fills the same cache the Service Worker plays from, the size shown matches audio/, and deleting it leaves progress alone', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  // 下载进的缓存必须就是 sw.js 播放时读的那个，名字对不上等于白下
  assert.equal(ui.match(/const AUDIO_CACHE = '([^']+)'/)[1], sw.match(/const AUDIO = '([^']+)'/)[1], 'app and sw.js agree on the audio cache name');
  // 「约 N MB」要和 audio/ 的真实大小对得上（±12%），录音增删后这里会红
  const mb = +ui.match(/const AUDIO_MB = (\d+)/)[1];
  let bytes = 0;
  for (const d of ['words', 'zx', 'kana']) {
    const p = path.join(dir, 'audio', d);
    if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) if (f.endsWith('.mp3')) bytes += fs.statSync(path.join(p, f)).size;
  }
  const real = bytes / 1048576;
  assert.ok(Math.abs(mb - real) / real < 0.12, 'AUDIO_MB ' + mb + ' vs audio/ ' + real.toFixed(0) + ' MB: update the constant');
  // 列的是全部三种发音，少一种就有词永远下不下来
  for (const f of ['audio/words/', 'audio/zx/', 'audio/kana/']) assert.ok(ui.includes("out.push('" + f), 'audioUrls lists ' + f);
  // 断点：缓存里已有的跳过；删除只碰缓存，不碰 localStorage
  assert.ok(/const miss = list\.filter\(u => !here\.has\(base \+ u\)\)/.test(ui), 'what is already cached is skipped, so a stopped download resumes');
  const del = ui.match(/dldel: async \(\) => \{[^}]*\}/)[0];
  assert.ok(del.includes('caches.delete(AUDIO_CACHE)') && !/localStorage|removeItem|state\.|kana\./.test(del), 'deleting the audio never touches saved progress');
  assert.ok(ui.includes('await zxClipsReady'), 'the count waits for the 专项 clip list, or it undercounts by thousands');
  // 下载中只改数字，不重建整行：重建会让「停止」丢焦点，读屏也会重念
  // 连点两下只下一份；清单没拿到先重取；存满不说成断网
  const start = ui.match(/^  async function dlStart\(\) \{[\s\S]*?^  \}/m)[0];
  assert.ok(/^\s*if \(dlBusy\) return;[^\n]*\n\s*dlBusy = true;\n\s*try \{/m.test(start) && start.indexOf('dlBusy = true') < start.search(/\bawait [a-z(]/) && /finally \{ dlBusy = false; \}/.test(start), 'dlStart takes the busy flag before its first await and frees it in finally');
  assert.ok(/const job = dl = /.test(start) && /while \(q\.length && !job\.stop\)/.test(start) && !/\bdl\.(stop|err|done)\b/.test(start), 'pull works on its own job object, not the shared dl');
  assert.ok(start.indexOf("fetch('audio/zx/clips.json')") < start.indexOf('audioState()') && /if \(!listed\) \{ dl = \{[^}]*err: 'net'/.test(start), 'an empty 专项 clip list is fetched again, and a failed fetch stops instead of downloading without 专项');
  assert.ok(start.includes("'QuotaExceededError' ? 'full'") && ui.includes("dl.err === 'full' ? '手机存储空间不够了"), 'a full disk says so, not 网络断了');
  assert.ok(ui.includes('dlTick()') && /function dlTick[\s\S]*?bar\.style\.width/.test(ui) && !/painted % 10 === 0.*outerHTML/.test(ui), 'progress updates in place while downloading');
});
t('session guards: 升到5级 celebration ignores keys and moves on once; focus comes back after a redraw; results are announced', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes('if (!S || S.party ||'), 'keys during the celebration neither grade again nor skip a card');
  const grade = ui.slice(ui.indexOf('    grade: d => {'), ui.indexOf('    giveUp:'));
  assert.ok(grade.includes('S.party = true;') && /const skip = \(\) => \{ if \(fired\) return; fired = true;/.test(grade) && grade.includes('S.party = false; go();'), 'timer and click call go() once');
  const show = ui.match(/^  function show\(html, bar\) \{[\s\S]*?^  \}/m)[0];
  assert.ok(/const f = S && \(app\.querySelector\('\.res'\) \|\| app\.querySelector\('button\.pri'\)\)/.test(show) && show.includes('f.focus({ preventScroll: true })'), 'show() puts focus back on the result or primary button during a session');
  for (const m of ui.matchAll(/'<div (role="status" )?class="res '/g)) assert.ok(m[1] || ui.slice(m.index, m.index + 120).includes('role="status"'), 'every answer result .res has role="status": ' + ui.slice(m.index, m.index + 60));
});
t('settings 关于: every number is counted from the data, so adding lessons / topics / examples never leaves it stale', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  const about = ui.slice(ui.indexOf("'<h3 class=\"gh\">关于</h3>"), ui.indexOf("{ title: '设置'"));
  for (const [label, expr] of [['单词', 'words.length'], ['假名', 'KanaCore.ITEMS.length'], ['专项', 'zxItems.length'], ['例句', 'Core.ownExamples.size']])
    assert.ok(about.includes(label) && about.includes(expr), '关于 counts ' + label + ' with ' + expr);
  assert.ok(!/>\s*\d{2,}\s*(词|个|张|句)/.test(about), 'no hard-coded totals in 关于');
  assert.ok(!/Nanami|合成人声|克隆/.test(ui), 'no stale or internal voice wording in the app');
});
t('settings recording mode offers only 男女交替 / 男声 / 女声', () => {
  const ui = html.match(/<script id="ui">([\s\S]*?)<\/script>/)[1];
  assert.ok(ui.includes("const modes = { alt:'男女交替', m:'男声', w:'女声' };"));
  assert.ok(!ui.includes('仅真人录音'));
  assert.ok(ui.includes("Object.entries(modes).map"));
});
console.log('\nselfcheck passed: ' + n + ' checks');
