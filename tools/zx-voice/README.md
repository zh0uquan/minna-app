# 专项录音

把专项里每一句（数字、价格、时刻、日期、量词……），以及没有真人录音的单词、例句、假名，做成男声、女声录音，放进 `audio/zx/`。声音照 `audio/words/` 里的真人单词录音合成（Irodori-TTS v5）。没有录音的句子，app 照旧用系统朗读。

## 在有 NVIDIA 显卡的 WSL 里跑

要：Windows 装好 NVIDIA 驱动（570 以上），WSL 里有 git、Node.js 18+，能推送 `zh0uquan/minna-app`。

```bash
git clone -b app https://github.com/zh0uquan/minna-app.git ~/minna-app
~/minna-app/tools/zx-voice/run.sh --test   # 先做 10 句，听 ~/minna-app/audio/zx/*.mp3
~/minna-app/tools/zx-voice/run.sh --test '^[ァ-ヶー]{1,3}$'   # 只做假名，听效果
~/minna-app/tools/zx-voice/run.sh          # 全部做完，自检，提交并推送到 app 分支
```

第一次要下载约 8GB（依赖和模型），装在 `~/.cache/minna-zx-voice`。约 1500 句 × 2 个声音。已有的录音会跳过，所以中断后再跑一次就接着做。

改了专项的读音或卡片之后，再跑一次 `run.sh`：新句子补上，不用的文件删掉。

## 文件

| 文件 | 作用 |
|---|---|
| `run.sh` | 装环境、生成、自检、推送 |
| `list.mjs` | 从 `index.html` 列出专项会读的每一句 |
| `make.py` | 用 Irodori-TTS 生成 mp3，写 `audio/zx/clips.json` |
