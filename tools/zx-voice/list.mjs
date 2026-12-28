// 列出专项会读的每一句（读音），以及当声音样本用的单词录音。
// node tools/zx-voice/list.mjs > list.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const coreSrc = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const vocab = html.match(/<script type="text\/plain" id="vocab">\n([\s\S]*?)<\/script>/)[1];
const numSrc = html.match(/<script id="num-core">([\s\S]*?)<\/script>/)[1];
const kanaSrc = html.match(/<script id="kana-core">([\s\S]*?)<\/script>/)[1];
const Core = new Function(coreSrc + '\nreturn Core;')();
const { NumCore: N, ZxCore: Z } = new Function('Core', numSrc + '\nreturn { NumCore, ZxCore };')(Core);
const K = new Function('Core', kanaSrc + '\nreturn KanaCore;')(Core);
const clips = JSON.parse(html.match(/const wordClips = (\{[\s\S]*?\}); \/\/ end clips/)[1]);
const synthetic = new Set(JSON.parse(html.match(/const syntheticWords = new Set\((\[.*?\])\);/)[1]));

export function speeches() {
  const { words } = Core.parseVocab(vocab);
  // 录音清单是超集：老的规则卡和固定表都列出来，删掉重复卡时不用重新生成已经有的录音。
  const base = Z.build(words), { groups } = Z.reference(base);
  const items = [...base, ...Object.values(groups).flat().flatMap(g => g.rows)];
  const out = new Set();
  for (const it of items) {
    if (it.speech) out.add(it.speech);
    if (it.sample) out.add(it.sample.reading);
    // 和 ZxCore.gen 一样的种子：卡 id + '|v' + 0..POOL-1
    if (it.gen) for (let i = 0; i < Z.POOL; i++) {
      const q = it.gen(N.rng(it.id + '|v' + i));
      out.add(q.speech);
      if (q.hearSpeech) out.add(q.hearSpeech);
    }
  }
  // 专项以外还在用合成声音的：没有真人录音的单词、例句、假名（片假名，は 读 ha 不读 wa）
  for (const w of words) if (synthetic.has(w.id)) out.add(w.speech);
  for (const w of words) { const e = Core.exampleOf(w); if (e) out.add(e.jp); }
  for (const it of K.ITEMS) out.add(K.toKata(it.speech));
  // 声音样本：专项里和单词表共用、有真人录音的词
  const refs = [...new Set(items.filter(it => it.wordId && clips[it.wordId] && !synthetic.has(it.wordId)).map(it => clips[it.wordId]))];
  return { speeches: [...out].filter(Boolean).sort(), refs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(speeches(), null, 1) + '\n');
