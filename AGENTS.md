# AGENTS.md

Study app for 《大家的日语》初级Ⅰ and Ⅱ (lessons 1–50), used mainly on iPhone and iPad Safari by Chinese-speaking beginners. Static site on GitHub Pages, no build step, no server, no dependencies.

## Shape of the code

`index.html` is the whole app: inline CSS plus six scripts, each with an `id` that `selfcheck.mjs` extracts by regex. Keep these ids and the `<script type="text/plain" id="vocab">` block intact.

| Script id | Job |
|---|---|
| `vocab` | Word list, verbatim copy of `vocab-L1-25.md` and `vocab-L26-50.md` (selfcheck compares them) |
| `core` | Pure logic: parser, Leitner SRS, merge, furigana split, voice pick, token check |
| `kana-core` | Pure kana logic: items, groups, distractors, audio path, backup/merge bundle |
| `num-core` | Pure 专项 logic: `NumCore` (number/time/date/counter readings) and `ZxCore` (card catalogue, questions, progress, dictation check) |
| `art` | Inline SVG: 饭团君 mascot and the 25 lesson icons |
| `ui` | DOM, events, TTS, Gist sync, service-worker registration |

Logic goes in `core` / `kana-core` / `num-core` as pure functions with a selfcheck assert; `ui` only wires it.

Other files: `sw.js` (offline cache), `manifest.webmanifest` and `icons/` (home-screen app), `audio/kana/*.mp3` (one clip per kana sound, see `audio/CREDITS.md`), `tools/zx-voice/` (makes the 专项 clips), `tests/webkit.mjs` (iPhone/iPad layout check).

## Checks before you finish

1. `node selfcheck.mjs` passes. Add an assert for any new logic.
2. `node tests/webkit.mjs` passes (setup in `README.md`; CI runs it on every push and keeps the screenshots as an artifact). It fails on overflow, buttons under 44pt, clipped text and page errors. When a layout bug gets past it, add the case to the check. Any layout or CSS change is checked in the Safari engine: Playwright `webkit` with the `iPhone 15 Pro` and `iPad Pro 11` device profiles, each in portrait and landscape (`… landscape`), light and dark, no page errors. Desktop Chrome alone is not enough; iOS Safari has broken "fixed" layouts before. The splash plays in every fresh context: set `sessionStorage['minna-splash-v1']` in `addInitScript` unless you are testing the splash.
3. Every text/background pair reaches 4.5:1 in light, dark and increased contrast; graphics 3:1.
4. Look at the screenshots yourself before calling the work done.

## Conventions the code does not explain

The owner's design rules (colours, progress model, page layouts, sound, content) are collected in Chinese in `DESIGN.md`. Read it before any UI change and keep it in sync with the bullets below.

- **Furigana** uses plain `<span class="rb">` / `<span class="rt">`, never native `<ruby>`: iOS Safari mispositions `<rt>`. The reading sits over the kanji only (`Core.furiSegments`); `.lead` starts a wide leading reading at the word's left edge.
- **Saved data** lives in localStorage keys `minna-srs-v1`, `minna-kana-v1`, `minna-zx-v1`, `minna-custom-v1`, `minna-sync-v1`, `minna-tab`, `minna-voice`, `minna-hints-v1`, `minna-recordings`, `minna-answer-sound`. Users have real progress in them: keep keys and record shapes backward compatible, and extend `sanitize*` / merge functions instead of replacing them.
- **Gist sync** merges per card by the newer `t` timestamp; a tie keeps local. The payload holds `state`, `kana`, `custom` and `zx`; a payload without `zx` (older app) still imports and leaves local 专项 progress alone. Each "重置…进度" sets `resetAt`, so older records from another device are dropped, not restored. The token stays in `minna-sync-v1` only, never in synced data or logs; `Core.tokenProblem` rejects a pasted gist URL or gist id with a plain hint.
- **Service worker**: bump `SHELL` in `sw.js` when you add a precached file. `index.html` is network-first so deploys reach users; requests to other origins (api.github.com) are never intercepted.
- **Voices** play recorded word clips first, with Japanese speech as fallback. Keep playback source labels hidden. Replay the same voice at 0.75× for slow listening. Kana play the recorded clips and fall back to TTS. 专项 plays `audio/zx/<stem>-m|w.mp3` from `audio/zx/clips.json` (kana reading → stem), made on the owner's GPU PC by `tools/zx-voice/run.sh` (Irodori-TTS cloning the word-clip voices). Without a clip it sends TTS the kana reading (ごごよじよんじゅっぷん), never digits, so the engine cannot guess a wrong reading. A change to 专项 readings or cards needs a rerun of `tools/zx-voice/run.sh`; `仅真人录音` skips these clips.
- **Colour**: Apple system colours via `:root` tokens. Each tab has one tint, switched by a body class: 单词 blue (default), 假名 pink (`body.tab-kana`), 专项 system yellow (`body.tab-zx`, `--num-*`). Yellow fills carry black text (`--on-num`, mapped to `--on-tint` on that tab) because white fails contrast on yellow. The yellow tint is its own token set and never borrows the warning banner's `--warn-*`. Green means correct, red wrong. Add new colours as tokens with light, dark and increased-contrast (light and dark) values. No literal colour outside the four token blocks, splash and mascot colours included (`--splash`, `--seal`, `--petal`, `--oni-ink`, `--white`); selfcheck fails on a stray hex.
- **Level dots**: 5 levels, one colour each, from an OKLCH ramp of the tab tint with even lightness steps (light mode L 0.80→0.40, dark 0.50→0.90, increased contrast darker/brighter): tokens `--wlv1–5`, `--klv1–5`, `--nlv1–5`, mapped to `--lv1–5` per tab and used by `.lv.l1–l5` (lists) and `.dots.l1–l5` (kana grid). Exception: 专项 runs yellow → orange (`#fde68a` `#facc15` `#fbbf24` `#f97316` `#ea580c` in light) because a dark yellow turns olive/brown, which the owner rejected. Lit dots are 7px, empty ones 5px grey, so colour is not the only signal; levels 3–5 reach 3:1 on the cell background (专项: level 5 only). Mastered is shown per tab (see `DESIGN.md` › 掌握的标记): 单词 and 专项 lists show 5 full dots only, no row tint (the owner rejected the tinted rows); the kana grid keeps its soft pink cell (`.kc.m` = `--kc-known`). Never a badge.
- **Study layout** keeps the today ring and 饭团君 together. Tapping the mascot must preserve the percentage. Keep the blue study button above lesson links. Stack sections on narrow screens and place lessons alongside daily work on iPad. Use 44px minimum tap targets and keep controls clear of safe areas.
- **Listening** hides readings until selection. Keep the four choices in two columns and check short landscape screens. Listening history lives under each word’s optional hear field. Example sentences currently cover lesson 1.
- **Calm UI**: status text appears once (today's numbers only under the home ring, never in the top bar; one legend per list or grid, not per row); rows stay compact; the toolbar title follows the page, and the lesson/topic picker is the title's pop-up menu. No points, streaks or badges.
- **Settings copy** is for users only: plain words about what happens to their progress, no developer terms (gist id, JSON, localStorage…).
- **Splash** plays once per app open (`sessionStorage` `minna-splash-v1`; `?splash` replays it), not at all under reduced motion. While it plays the page and `theme-color` are blue; after the seal lands it holds 0.6 s, then zooms out and fades while the home page rises in. Tap or any key skips.
- **Kana 抄写** is a 田字格 canvas per character: practice only, never saved or scored; Apple Pencil pressure changes the stroke and palm touches are ignored while the pen writes.
- **专项 tab** (`ZxCore`): topics 数字 / 价格 / 时刻 / 日期 / 时间长短 / 相对时间 / 量词 (extra counters 冊 個 本 杯 匹 頭 羽 足 度 last). No order, no locks, no daily new-card cap: any topic or lesson starts at once, a session holds up to 12 cards and the next one follows. Items that are literally in the word list (先週, 14日, 一つ, 一人, 午前, 百…) reuse that word's record in `minna-srs-v1`: 认读 = 日→中, 听写/选择 = 中→日, so learning a word in either tab shows in both; they never take the 单词 daily new-word quota. Rule-generated cards (price tags, clocks, dates, counts) live in `minna-zx-v1` under `n:` ids with skills `read` / `hear`; once shipped an id is never renamed. A card has `ZxCore.POOL` (30) fixed numbers (seeds `id|v0`…`id|v29`); card id + day picks one, so every line can be recorded ahead (`tools/zx-voice`). Readings follow the textbook (7時 しちじ, 9時 くじ first, other readings shown and accepted), clock times are 12-hour with 午前/午後, years are Western calendar only. Dictation is graded by the app; reading is self-graded.
- **Progress model** (same on all tabs): a card's level is the lowest of its skills (单词: 认读 `jazh`, 说写 `zhja`, 听音 `hear`; 假名: `read`, `listen`; 专项 rule cards: `read`, `hear`; 专项 words use the 单词 record). A skill not opened yet counts as level 1. States: 未学 (no first skill) · 学习中 · 掌握 (every skill at 5 with the last answer right). Dots show this level. The first correct 认读 opens the other skills for the next day; old 单词 records without `hear` get listening due at once. Listening is a card type inside 开始学习 (`dir: 'hear'`, four choices), not a separate daily goal; 按课听力 stays as extra practice that still grades `hear`.
- **Daily goals are soft**: 单词 `Core.NEW_PER_DAY` = 20, then 「再学 10 个」 (`Core.pickMore`) as often as wanted; 假名 3 groups, then 「再学 1 组」 (`KanaCore.pickMoreGroups`). The home ring (单词 and 假名) shows today's queue done % (`Core.todayQueue` / `kToday`), reviews included, with 今日 / 新词 or 新组 / 待复习 under it. The top bar has no stats; 专项 has no daily goal or ring, and its top bar holds 连播 / 显示. Over 100 due reviews the home says 建议先复习 but never blocks. The owner studies two lessons a week and may go faster.
- **Locks with early start**: the next lesson / kana group unlocks when 80% reach 认读 ≥ 2 (same day). A locked lesson's word list offers 「提前学第 N 课」 and an unlocked one 「学第 N 课的新词」; kana offers 「提前学下一组」. Early start raises `highWater`, which never goes back down.
- **专项 home** (`zxTiles`, see `DESIGN.md` › 专项首页): a status card (`.zstatus`: due → 还有 n 个要复习。 + 继续学习, no mascot; nothing started → smile mascot; done → cheer + hop mascot and 再学 12 个) above a grid of topic tiles (`.zgrid`, 2 per row on iPhone, at most 4 on iPad). Each tile holds name + "n 张", an object sticker (`zSticker`: number plate, price tag, clock, calendar, `3時間`, 昨日→明日, `3本` bars; black outline, cell white and tint only) and 10 level squares (`zSquares`: cards sorted by level, each square = 10%, coloured `--lv1–5`, grey = not started). A tile opens the detail page (`zxHome`): back to tiles, a hero card (sticker, sub, 共 n 张, ● 掌握 / ● 学习中), black-pill capsule groups (`.zgroups.caps`), then the list (5 dots) and 学这组.
- **Progress bar** (`progBar`, 单词 lesson cards only): one 8px bar in three parts (掌握 = `--tint`, 学习中 = the same tint at `--learn-a` opacity, 未学 = track) and a two-row key grid: ● 掌握 n with 共 N 词 on the right, then ● 学习中 n (cards are only ~165pt wide on iPad, so one line does not fit); the header holds only the chip and name, and cards in a row stay equal height with content at the top (`.les` is a flex column; WebKit centres block-button content otherwise). Kana row headers keep their ≥2级 text. Word-list rows show level dots only; mastery is 5 full dots plus the dots' screen-reader label.
- **Wording**: buttons and done text come from the table in `DESIGN.md` › 按钮和完成文字 (开始学习 → 继续学习 → 再学 N 个; done = `doneLine`: 今天的学习完成了。/ 还有 n 个要复习。). Add a new phrase to that table first.
- **Motion** plays once, answers a user action, and is off under `prefers-reduced-motion`.
- **UI copy** is Simplified Chinese. Keep the UI minimal: remove elements that stop serving a purpose.

## Product rules from the owner

- Study flow is recall → reveal → self-grade.
- Write only romaji-free vocab screens; romaji appears only as the optional answer-side label on the 假名 tab.
- Keep it free of points, streaks and leaderboards. 饭团君 appears only on completion, empty and summary screens.
- Example sentences and word data come from people or licensed sources, never generated text. 专项 readings are rule-generated from `NumCore`, not AI text.
- The word list was compiled from memory and is not checked against the book; corrections go into both `vocab-L1-25.md` and the `vocab` block. Never edit an existing line casually: word ids are `lesson|写法|读音`, so a changed line loses its progress.

## Recorded word audio (private, not in this repo)

Full-lesson word recordings (《大家的日语》 第1–50课, from 喜马拉雅 album 24761128) live in the **private** repo [zh0uquan/minna-audio](https://github.com/zh0uquan/minna-audio): `raw/lesson-NN.mp3` plus `tracks.tsv`; its README says where they came from. Get them with `gh repo clone zh0uquan/minna-audio ~/minna-audio`. To cut them into per-word clips, follow `skills/split-word-audio/SKILL.md` in that repo. The cut per-word clips are committed here in `audio/words/<stem>-m|w.mp3` and ship with the Pages site (the owner's choice for personal study; words with no recording use Kokoro-synthesized voices). Never commit the full-lesson recordings (`raw/`) here. On the owner's Windows PC a working copy also sits in `C:\Users\k64154312\Documents\minna-audio\`.

## Deploy

GitHub Pages serves the `app` branch, folder `/`. Push to `app`; the site updates at https://zh0uquan.github.io/minna-app/ a minute later. Use relative URLs only: the site lives under `/minna-app/`.
