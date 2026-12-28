"""Make audio/zx/<stem>-m.mp3 and -w.mp3 for every 专项 line with Irodori-TTS, then write audio/zx/clips.json.

python make.py --list list.json [--device cuda] [--limit N]
Files that already exist are kept, so a rerun only makes the new lines.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import imageio_ffmpeg
import soundfile as sf
from irodori_tts.inference_runtime import (
    InferenceRuntime,
    RuntimeKey,
    SamplingRequest,
    download_hf_checkpoint,
    save_wav,
)

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "audio" / "zx"
WORDS = ROOT / "audio" / "words"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
CHECKPOINT = "Aratako/Irodori-TTS-v5-Small"
REF_SECONDS = 20.0  # voice sample length per speaker
TRIES = 4
# trim silence at both ends, then match the loudness of the word clips
TRIM = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse"


def stem(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]


def seed(text: str, voice: str, attempt: int) -> int:
    return int(hashlib.sha1(f"{text}|{voice}|{attempt}".encode("utf-8")).hexdigest()[:8], 16)


def ffmpeg(*args: str) -> None:
    subprocess.run([FFMPEG, "-v", "error", "-y", *args], check=True)


def seconds_of(path: Path) -> float:
    return sf.info(str(path)).duration


def plausible(text: str, secs: float) -> bool:
    n = len(text)  # about one kana per mora
    return 0.06 * n + 0.15 <= secs <= 0.3 * n + 1.2


def reference(stems: list[str], voice: str, tmp: Path) -> list[str]:
    """Word clips of one speaker, as wav, up to REF_SECONDS in total."""
    out, total = [], 0.0
    for s in stems:
        src = WORDS / f"{s}-{voice}.mp3"
        if not src.exists():
            continue
        dst = tmp / f"ref-{voice}-{s}.wav"
        ffmpeg("-i", str(src), "-ac", "1", "-ar", "48000", str(dst))
        out.append(str(dst))
        total += seconds_of(dst)
        if total >= REF_SECONDS:
            break
    if not out:
        sys.exit(f"no {voice} word clips under {WORDS}")
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", required=True)
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--limit", type=int, default=0, help="make at most N lines (for a quick test)")
    ap.add_argument("--only", default="", help="make only lines matching this regex (for a quick test)")
    a = ap.parse_args()

    data = json.loads(Path(a.list).read_text("utf-8"))
    texts: list[str] = data["speeches"]
    if a.only:
        import re
        texts = [t for t in texts if re.search(a.only, t)]
    if a.limit:
        texts = texts[: a.limit]
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("*.part"):  # left by an interrupted run
        f.unlink()
    todo = [(t, v) for t in texts for v in ("m", "w") if not (OUT / f"{stem(t)}-{v}.mp3").exists()]
    print(f"{len(texts)} lines, {len(todo)} clips to make", flush=True)

    if todo:
        gpu = a.device != "cpu"
        runtime = InferenceRuntime.from_key(RuntimeKey(
            checkpoint=download_hf_checkpoint(CHECKPOINT),
            model_device=a.device,
            model_precision="bf16" if gpu else "fp32",
            codec_device=a.device,
        ))
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            refs = {v: reference(data["refs"], v, tmp) for v in ("m", "w")}
            failed = []
            done = 0
            for voice in ("m", "w"):
                pending = [t for t, v in todo if v == voice]
                for attempt in range(TRIES):
                    retry = []
                    for i in range(0, len(pending), a.batch):
                        chunk = pending[i : i + a.batch]
                        reqs = [SamplingRequest(text=t, ref_wavs=refs[voice], seed=seed(t, voice, attempt)) for t in chunk]
                        for t, res in zip(chunk, runtime.synthesize_batch(reqs)):
                            wav = tmp / "out.wav"
                            save_wav(wav, res.audio, res.sample_rate)
                            trimmed = tmp / "trim.wav"
                            ffmpeg("-i", str(wav), "-af", TRIM, str(trimmed))
                            if not plausible(t, seconds_of(trimmed)):
                                retry.append(t)
                                continue
                            # encode beside the target, then rename: an interrupted run never leaves a partial mp3 that reruns would skip
                            final = OUT / f"{stem(t)}-{voice}.mp3"
                            part = final.with_suffix(".mp3.part")
                            ffmpeg("-i", str(trimmed), "-af", "loudnorm=I=-18:TP=-1.5", "-ac", "1", "-ar", "44100",
                                   "-b:a", "64k", "-f", "mp3", str(part))
                            os.replace(part, final)
                            done += 1
                        print(f"  {voice} try {attempt + 1}: {done}/{len(todo)} done", flush=True)
                    pending = retry
                    if not pending:
                        break
                failed += [(t, voice) for t in pending]
            for t, v in failed:
                print(f"  gave up ({v}): {t}  -> app uses system speech for it", flush=True)

    # clips.json lists only lines that have both voices; files no longer used are removed
    keep = {t: stem(t) for t in data["speeches"]
            if all((OUT / f"{stem(t)}-{v}.mp3").exists() for v in ("m", "w"))}
    if a.limit:
        keep = {t: s for t, s in keep.items() if t in set(texts)}
    used = {f"{s}-{v}.mp3" for s in keep.values() for v in ("m", "w")}
    if not a.limit:
        for f in OUT.glob("*.mp3"):
            if f.name not in used:
                f.unlink()
    (OUT / "clips.json").write_text(json.dumps(dict(sorted(keep.items())), ensure_ascii=False, indent=0) + "\n", "utf-8")
    print(f"clips.json: {len(keep)} of {len(data['speeches'])} lines have recordings", flush=True)


if __name__ == "__main__":
    main()
