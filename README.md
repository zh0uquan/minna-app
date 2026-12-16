# minna-app

《大家的日语》初级Ⅰ（第 1~25 课）背单词 + 平假名/片假名，单个 HTML 文件，无外部依赖。

- 间隔重复：5 级 Leitner 卡片盒（1/3/7/14/30 天），日→中与中→日分开记录
- 假名：五十音图、认读闪卡、听音选假名
- 抄写方格（手指 / Apple Pencil）、添加单词
- 进度存浏览器 localStorage，可选用私密 GitHub Gist 在设备间同步（令牌只需 gist 权限）

使用：直接打开 `index.html`，或打开 GitHub Pages 网站（从 `app` 分支发布）。给开发代理看的说明见 `AGENTS.md`。

自检：`node selfcheck.mjs`

注意：单词表凭 AI 记忆整理，未逐词对照教材，请以书为准。
