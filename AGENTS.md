# AGENTS.md

Study app for 《大家的日语》初级Ⅰ and Ⅱ (lessons 1–50), used mainly on iPhone and iPad Safari by Chinese-speaking beginners. Static site on GitHub Pages, no build step, no server, no dependencies.

## Done means both checks pass

```
node selfcheck.mjs      # logic, data, saved ids, design rules, docs
node tests/webkit.mjs   # iPhone / iPad layout in the Safari engine; setup in README.md
```

CI runs both on every push and keeps the screenshots. Report the command output and the screenshots you looked at, not a summary.

When the same mistake can happen twice, make it a check, not a sentence in this file: an assert in `selfcheck.mjs` or a case in `tests/webkit.mjs`, with a failure message that names the fix. Prove a new check by making it fail once on the real mistake. The `ok` lines of `node selfcheck.mjs` list every enforced rule; read them instead of restating them here.

## Shape of the code

`index.html` is the whole app: inline CSS plus six scripts, each with an `id` that `selfcheck.mjs` extracts by regex. Keep these ids and the `<script type="text/plain" id="vocab">` block intact.

| Script id | Job |
|---|---|
| `vocab` | Word list, verbatim copy of `vocab-L1-25.md` and `vocab-L26-50.md` |
| `core` | Pure logic: parser, Leitner SRS, merge, furigana split, voice pick, token check |
| `kana-core` | Pure kana logic: items, groups, distractors, audio path, backup/merge bundle |
| `num-core` | Pure 专项 logic: `NumCore` (number/time/date/counter readings) and `ZxCore` (cards, questions, progress, dictation check) |
| `art` | Inline SVG: 饭团君 mascot and the 25 lesson icons |
| `ui` | DOM, events, TTS, Gist sync, service-worker registration |

Logic goes in `core` / `kana-core` / `num-core` as pure functions with a selfcheck assert; `ui` only wires it.

Other files: `sw.js` (offline cache), `manifest.webmanifest` and `icons/` (home-screen app), `audio/` (clips, sources in `audio/CREDITS.md`), `tools/zx-voice/` (makes the 专项 clips), `tests/` (layout check and the frozen id list).

## Where the rules live

`FEATURES.md` (Chinese) lists what the app does, how to reach each feature and which check covers it; a new feature adds its row, and an empty check cell is a gap to close. `DESIGN.md` (Chinese) holds the owner's UI rules and every option they rejected. Read it before a UI change. When a rule changes, change `DESIGN.md` first, then the code, then the check.

## Judgment the checks cannot make

- **Show first.** Big changes to layout, rules or colour go to the owner as options or a `preview-*.html` with screenshots. Build after they pick.
- **Saved data is real.** Users keep progress in localStorage (`minna-*` keys) and a private Gist. Extend `sanitize*` and the merge functions; never replace a record shape. Card ids are frozen in `tests/shipped-ids.txt`, so editing a vocab line, a kana item or a 专项 card id loses that card's progress. 专项 has two lists: `ZxCore.build` (the lesson catalogue, all frozen ids) and `ZxCore.reference` (the canonical cards the app shows, one id per question; `node selfcheck.mjs` prints the count). A legacy card the fixed tables cover stays in `build` and comes back only for a user who has old records on it.
- **Safari is the target.** A pass in desktop Chrome is not evidence. iOS Safari mispositions native `<ruby>` (use the `.rb` / `.rt` spans) and has broken "fixed" layouts before. `tests/webkit.mjs` cannot hear sound or test Apple Pencil, backdrop blur or the iPhone voice list; say so when a change touches them.
- **Copy** is Simplified Chinese, short, and about what happens to the user's progress. No developer words in the UI (gist id, JSON, localStorage, voice vendors). Remove UI that stops serving a purpose.
- **Content** comes from people or licensed sources, never generated text. 专项 readings come from the `NumCore` rules. The word list was compiled from memory and not checked against the book; example sentences: lesson 1 has its own set; lesson 2+ were written per lesson by the assistant at the owner's request on 2026-12-23 (`Core.ownExamples`). The word list itself still comes from people or licensed sources, never generated text.
- **Study flow** is recall → reveal → self-grade. No romaji on vocab screens. Kana 抄写 is practice only, never saved or scored.
- **Voices**: a recorded clip first, TTS as fallback. TTS gets the kana reading, never digits, so it cannot guess a wrong reading. `tools/zx-voice` makes cloned m/w voices for every 专项 line, synthetic words, every example sentence and the kana; a change to any of them needs `tools/zx-voice/run.sh` rerun on the owner's GPU PC.
- **Service worker**: bump `SHELL` in `sw.js` when the precached shell changes. `index.html` is network-first so deploys reach users.

## Recorded word audio

Full-lesson word recordings (《大家的日语》 第1–50课, from 喜马拉雅 album 24761128) live in the **private** repo [zh0uquan/minna-audio](https://github.com/zh0uquan/minna-audio): `raw/lesson-NN.mp3` plus `tracks.tsv`. Get them with `gh repo clone zh0uquan/minna-audio ~/minna-audio`; cut them with `skills/split-word-audio/SKILL.md` in that repo. The cut per-word clips are committed here in `audio/words/<stem>-m|w.mp3` and ship with the site (the owner's choice for personal study; words with no recording use Kokoro-synthesized voices). Never commit the full-lesson recordings here.

## Deploy

GitHub Pages serves the `app` branch, folder `/`; the site updates at https://zh0uquan.github.io/minna-app/ a minute after a push. `app` is the live site, so push only when the owner asks. Use relative URLs only: the site lives under `/minna-app/`.
