# AGENTS.md

Study app for 《大家的日语》初级Ⅰ (lessons 1–25), used mainly on iPhone and iPad Safari by Chinese-speaking beginners. Static site on GitHub Pages, no build step, no server, no dependencies.

## Shape of the code

`index.html` is the whole app: inline CSS plus five scripts, each with an `id` that `selfcheck.mjs` extracts by regex. Keep these ids and the `<script type="text/plain" id="vocab">` block intact.

| Script id | Job |
|---|---|
| `vocab` | Word list, verbatim copy of `vocab-L1-25.md` (selfcheck compares them) |
| `core` | Pure logic: parser, Leitner SRS, merge, furigana split, voice pick |
| `kana-core` | Pure kana logic: items, groups, distractors, audio path |
| `art` | Inline SVG: 饭团君 mascot and the 25 lesson icons |
| `ui` | DOM, events, TTS, Gist sync, service-worker registration |

Logic goes in `core` / `kana-core` as pure functions with a selfcheck assert; `ui` only wires it.

Other files: `sw.js` (offline cache), `manifest.webmanifest` and `icons/` (home-screen app), `audio/kana/*.mp3` (one clip per kana sound, see `audio/CREDITS.md`).

## Checks before you finish

1. `node selfcheck.mjs` passes. Add an assert for any new logic.
2. Any layout or CSS change is checked in the Safari engine: Playwright `webkit` with the `iPhone 15 Pro` and `iPad Pro 11` (portrait and landscape) device profiles, light and dark, no page errors. Desktop Chrome alone is not enough; iOS Safari has broken "fixed" layouts before.
3. Every text/background pair reaches 4.5:1 in light, dark and increased contrast; graphics 3:1.
4. Look at the screenshots yourself before calling the work done.

## Conventions the code does not explain

- **Furigana** uses plain `<span class="rb">` / `<span class="rt">`, never native `<ruby>`: iOS Safari mispositions `<rt>`. The reading sits over the kanji only (`Core.furiSegments`); `.lead` starts a wide leading reading at the word's left edge.
- **Saved data** lives in localStorage keys `minna-srs-v1`, `minna-kana-v1`, `minna-custom-v1`, `minna-sync-v1`, `minna-tab`, `minna-voice`, `minna-hints-v1`. Users have real progress in them: keep keys and record shapes backward compatible, and extend `sanitize*` / merge functions instead of replacing them.
- **Gist sync** merges per card by the newer `t` timestamp; a tie keeps local. The token stays in `minna-sync-v1` only, never in synced data or logs.
- **Service worker**: bump `SHELL` in `sw.js` when you add a precached file. `index.html` is network-first so deploys reach users; requests to other origins (api.github.com) are never intercepted.
- **Voices**: words use the browser's Japanese TTS. On iOS web pages only built-in voices (Kyoko) are exposed; downloaded ones like O-ren are not. Novelty voices (Eddy, Flo, Rocko…) are filtered out. Kana play the recorded clips and fall back to TTS.
- **Colour**: Apple system colours via `:root` tokens; the 单词 tab tints blue, the 假名 tab pink (`body.tab-kana`). Green means correct, red wrong. Add new colours as tokens with light, dark and increased-contrast values.
- **Motion** plays once, answers a user action, and is off under `prefers-reduced-motion`.
- **UI copy** is Simplified Chinese. Keep the UI minimal: remove elements that stop serving a purpose.

## Product rules from the owner

- Study flow is recall → reveal → self-grade.
- Write only romaji-free vocab screens; romaji appears only as the optional answer-side label on the 假名 tab.
- Keep it free of points, streaks and leaderboards. 饭团君 appears only on completion, empty and summary screens.
- Example sentences and word data come from people or licensed sources, never generated text.
- The word list was compiled from memory and is not checked against the book; corrections go into both `vocab-L1-25.md` and the `vocab` block.

## Deploy

GitHub Pages serves the `app` branch, folder `/`. Push to `app`; the site updates at https://zh0uquan.github.io/minna-app/ a minute later. Use relative URLs only: the site lives under `/minna-app/`.
