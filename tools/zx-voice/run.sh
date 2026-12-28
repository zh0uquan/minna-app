#!/usr/bin/env bash
# 一条命令：装好 Irodori-TTS → 生成专项录音 → 自检 → 提交并推送到 app 分支。
#   tools/zx-voice/run.sh          全部生成并推送
#   tools/zx-voice/run.sh --test   只做 10 句，放在 audio/zx，不提交（先听听看）
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
home="${MINNA_VOICE_HOME:-$HOME/.cache/minna-zx-voice}"
irodori="$home/Irodori-TTS"
pin=149d17f3a45d6c81c132c79c5f17d7bd4780af2b
export HF_ENDPOINT="${HF_ENDPOINT:-https://huggingface.co}"  # 通过本机代理直连，避免镜像的错误跳转
export HF_HUB_DISABLE_XET="${HF_HUB_DISABLE_XET:-1}"  # 避免 Xet 跳到不可达的 CDN
export HF_HUB_ETAG_TIMEOUT="${HF_HUB_ETAG_TIMEOUT:-60}"
export HF_HUB_DOWNLOAD_TIMEOUT="${HF_HUB_DOWNLOAD_TIMEOUT:-300}"
test_run=0
[[ "${1:-}" == "--test" ]] && test_run=1
only="${2:-}"

say() { printf '\n== %s\n' "$*"; }
die() { printf '\n!! %s\n' "$*" >&2; exit 1; }

say "检查环境"
command -v nvidia-smi >/dev/null || die "找不到 nvidia-smi：在 Windows 装好 NVIDIA 驱动（570 以上），WSL 里不要装 Linux 驱动"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
command -v gcc >/dev/null || die "缺 gcc：请先运行 sudo apt-get update && sudo apt-get install -y gcc g++，Triton 需要它编译 GPU 代码"
command -v git >/dev/null || die "缺 git：sudo apt install -y git"
command -v node >/dev/null || die "缺 Node.js（18 以上）：sudo apt install -y nodejs，或用 nvm"
if ! command -v uv >/dev/null; then
  say "安装 uv"
  wget -qO- https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi
cd "$repo"
branch="$(git branch --show-current)"
[[ "$branch" == app ]] || die "要在 app 分支上运行（现在是 ${branch:-detached HEAD}）：git switch app"
[[ -z "$(git status --porcelain -- . ':!audio/zx' ':!tools/zx-voice/run.sh')" ]] || die "minna-app 里有没提交的改动，先处理：git status"
git pull --ff-only origin app

say "准备 Irodori-TTS（第一次要下载约 3GB 依赖和 5GB 模型）"
mkdir -p "$home"
[[ -d "$irodori/.git" ]] || git clone https://github.com/Aratako/Irodori-TTS.git "$irodori"
git -C "$irodori" fetch -q origin
git -C "$irodori" checkout -q "$pin"
export UV_HTTP_TIMEOUT="${UV_HTTP_TIMEOUT:-300}"
for try in 1 2 3; do  # 网络慢时下载会超时，重试接着下
  (cd "$irodori" && uv sync --extra cu128 && uv pip install -q imageio-ffmpeg) && break
  (( try < 3 )) || die "依赖装不上（网络）。再跑一次 run.sh 会接着下"
done
py="$irodori/.venv/bin/python"
export PYTHONPATH="$irodori${PYTHONPATH:+:$PYTHONPATH}"  # irodori_tts 不是装好的包，从源码目录导入
"$py" -c "import torch; assert torch.cuda.is_available(), 'PyTorch 看不到显卡'; print(torch.cuda.get_device_name(0))"

say "列出专项的每一句"
node "$here/list.mjs" > "$home/list.json"

say "生成录音（男声 + 女声，已有的跳过）"
if (( test_run )); then
  "$py" "$here/make.py" --list "$home/list.json" --limit 10 ${only:+--only "$only"}
  say "试做完成：听 $repo/audio/zx/*.mp3。满意就去掉 --test 再跑一次。"
  say "不要的话：git checkout audio/zx; git clean -fd audio/zx"
  exit 0
fi
"$py" "$here/make.py" --list "$home/list.json"

say "自检"
node selfcheck.mjs > "$home/selfcheck.log" || { tail -30 "$home/selfcheck.log"; die "自检没通过，没有提交"; }
tail -1 "$home/selfcheck.log"

say "提交并推送"
git add audio/zx
if git diff --cached --quiet; then
  echo "录音没有变化，不用推送"
else
  git commit -q -m "专项录音：$(python3 -c 'import json,sys;print(len(json.load(open(sys.argv[1]))))' audio/zx/clips.json) 句（Irodori-TTS，男声 + 女声）"
  # 生成要跑很久，期间 app 可能有别的推送：先接到最新的 app 上再推
  git pull --rebase origin app || die "接不上最新的 app（多半是 audio/zx/clips.json 冲突）：解决后 git rebase --continue，或 git rebase --abort 再跑一次 run.sh"
  git push origin HEAD:app
  echo "已推送。约 1 分钟后网站更新：https://zh0uquan.github.io/minna-app/"
fi
