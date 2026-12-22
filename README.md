# minna-app

《大家的日语》初级Ⅰ・Ⅱ（第 1~50 课）背单词 + 平假名/片假名，录音随网站提供。

第 26~50 课按录音整理，中文释义和读音待对照教材校对。单词录音在 `audio/words/`，缺录音的词用 Kokoro 合成的日语男女声；专项录音由 `tools/zx-voice` 生成。录音加载失败时使用系统朗读。

- 间隔重复：5 级 Leitner 卡片盒（1/3/7/14/30 天），日→中与中→日分开记录
- 假名：五十音图、认读闪卡、听音选假名
- 抄写方格（手指 / Apple Pencil）、添加单词
- 进度存浏览器 localStorage，可选用私密 GitHub Gist 在设备间同步（令牌只需 gist 权限）

使用：直接打开 `index.html`，或打开 GitHub Pages 网站（从 `app` 分支发布）。给开发代理看的说明见 `AGENTS.md`。

自检：`node selfcheck.mjs`

iPhone / iPad 版面检查（Safari 引擎）：`cd tests && npm install && npx playwright install --with-deps webkit && node webkit.mjs`。每次推送 GitHub Actions 都会跑这两项。

注意：单词表凭 AI 记忆整理，未逐词对照教材，请以书为准。
