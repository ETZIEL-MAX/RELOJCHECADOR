import json
import math
import os
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
DATA_FILE = PROJECT / "data" / "narration-lines.json"
CLIPS_DIR = PROJECT / "public" / "audio" / "clips"
AUDIO_DIR = PROJECT / "public" / "audio"
TIMELINE_OUT = PROJECT / "src" / "generated-timeline.json"

VIDEO_TOOLS_ROOT = Path(r"C:\Users\USUARIO\Documents\video")
MIXKIT_ROOT = VIDEO_TOOLS_ROOT / "assets" / "biblioteca-audio" / "mixkit"
PIPER_DIR = VIDEO_TOOLS_ROOT / "assets" / "voices" / "piper"

FPS = 30
TARGET_RMS_DB = -18.0
PEAK_LIMIT = 10 ** (-1.5 / 20.0)


def normalize_and_fade(samples: np.ndarray, sr: int) -> np.ndarray:
    if samples.ndim > 1:
        samples = samples.mean(axis=1)
    samples = samples.astype(np.float64)
    # Trim leading/trailing near-silence (> -52 dB) keeping 25 ms breath
    thresh = 10 ** (-52.0 / 20.0)
    idx = np.where(np.abs(samples) > thresh)[0]
    if len(idx) > 0:
        pad = int(0.025 * sr)
        start = max(0, int(idx[0]) - pad)
        end = min(len(samples), int(idx[-1]) + pad)
        samples = samples[start:end]

    rms = np.sqrt(np.mean(samples ** 2) + 1e-12)
    target_rms = 10 ** (TARGET_RMS_DB / 20.0)
    samples = samples * (target_rms / rms)
    peak = np.max(np.abs(samples))
    if peak > PEAK_LIMIT:
        samples = np.tanh(samples / peak * 1.15) * PEAK_LIMIT

    fade_n = min(int(0.012 * sr), len(samples) // 4)
    if fade_n > 0:
        ramp = np.linspace(0.0, 1.0, fade_n)
        samples[:fade_n] *= ramp
        samples[-fade_n:] *= ramp[::-1]
    return samples.astype(np.float32)


def load_tts():
    # 1. Try Piper Mexican / Spanish neural voice if available locally
    if PIPER_DIR.exists():
        onnx_files = sorted(PIPER_DIR.glob("*es*.onnx"))
        if not onnx_files:
            onnx_files = sorted(PIPER_DIR.glob("*.onnx"))
        if onnx_files:
            from piper import PiperVoice
            chosen = onnx_files[0]
            print(f"Usando voz local Piper: {chosen.stem}")
            pv = PiperVoice.load(str(chosen))

            def synth_piper(text: str, out_wav: Path):
                with wave.open(str(out_wav), "wb") as w:
                    pv.synthesize_wav(text, w)

            return f"piper:{chosen.stem}", synth_piper

    # 2. Try Kokoro ONNX local Spanish voice via HyperFrames cache or kokoro_onnx
    hf_cache = Path.home() / ".cache" / "hyperframes"
    kokoro_candidates = list(hf_cache.rglob("kokoro*.onnx")) if hf_cache.exists() else []
    if not kokoro_candidates:
        local_hf = VIDEO_TOOLS_ROOT / ".hyperframes"
        if local_hf.exists():
            kokoro_candidates = list(local_hf.rglob("kokoro*.onnx"))
    if kokoro_candidates:
        from kokoro_onnx import Kokoro
        model_path = kokoro_candidates[0]
        voices_bin = list(model_path.parent.glob("voices*.bin"))[0]
        kokoro = Kokoro(str(model_path), str(voices_bin))
        voice_name = "em_alex" if "em_alex" in kokoro.get_voices() else "ef_dora"
        print(f"Usando voz local Kokoro: {voice_name}")

        def synth_kokoro(text: str, out_wav: Path):
            audio, sr = kokoro.create(text, voice=voice_name, speed=1.04, lang="es")
            sf.write(str(out_wav), audio, sr)

        return f"kokoro:{voice_name}", synth_kokoro

    # 3. Fallback: HyperFrames CLI local TTS
    print("Usando npx hyperframes tts (Kokoro Spanish em_alex)")

    def synth_hf(text: str, out_wav: Path):
        txt_path = out_wav.with_suffix(".txt")
        txt_path.write_text(text, encoding="utf-8")
        env = os.environ.copy()
        env["HYPERFRAMES_PYTHON"] = sys.executable
        env["HYPERFRAMES_SKIP_SKILLS"] = "1"
        subprocess.run(
            ["npx.cmd", "--yes", "hyperframes@0.8.181", "tts", str(txt_path), "-v", "em_alex", "-l", "es", "-o", str(out_wav)],
            cwd=str(VIDEO_TOOLS_ROOT),
            env=env,
            check=True,
        )
        txt_path.unlink(missing_ok=True)

    return "hyperframes:em_alex", synth_hf


def main():
    CLIPS_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    # Copy real Mixkit music & SFX into public/audio/
    music_src = MIXKIT_ROOT / "musica" / "corporate-music" / "480-curiosity.mp3"
    whoosh_src = MIXKIT_ROOT / "efectos" / "whoosh" / "1492-cinematic-whoosh-fast-transition.mp3"
    pop_src = MIXKIT_ROOT / "efectos" / "whoosh" / "3005-explainer-video-pops-whoosh-light-pop.mp3"
    has_music = False
    has_whoosh = False
    has_pop = False
    if music_src.exists():
        shutil.copy2(music_src, AUDIO_DIR / "music.mp3")
        has_music = True
    if whoosh_src.exists():
        shutil.copy2(whoosh_src, AUDIO_DIR / "whoosh.mp3")
        has_whoosh = True
    if pop_src.exists():
        shutil.copy2(pop_src, AUDIO_DIR / "pop.mp3")
        has_pop = True

    voice_id, synthesize = load_tts()
    lines = json.loads(DATA_FILE.read_text(encoding="utf-8"))

    cursor_frame = 6  # arranque inmediato con 0.2s de aire
    timeline_beats = []

    for idx, item in enumerate(lines):
        raw_wav = CLIPS_DIR / f"{item['id']}_raw.wav"
        final_wav = CLIPS_DIR / f"{item['id']}.wav"
        synthesize(item["spoken"], raw_wav)
        data, sr = sf.read(str(raw_wav))
        raw_wav.unlink(missing_ok=True)
        norm = normalize_and_fade(data, sr)
        sf.write(str(final_wav), norm, sr, subtype="PCM_16")

        dur_sec = len(norm) / sr
        voice_frames = math.ceil(dur_sec * FPS)
        # Cierre de golpe en la última línea: sin cola muerta al final
        is_last = idx == len(lines) - 1
        gap_frames = 2 if is_last else 6  # ~0.2s entre ideas

        # Distribuir palabras del subtítulo proporcionalmente a su longitud sobre voice_frames
        words_raw = item["subtitle"].split()
        weights = [max(2, len(w)) for w in words_raw]
        total_w = sum(weights)
        w_cursor = cursor_frame
        words = []
        for wi, w in enumerate(words_raw):
            span = voice_frames - (w_cursor - cursor_frame) if wi == len(words_raw) - 1 else max(2, round(voice_frames * weights[wi] / total_w))
            words.append({"word": w, "from": w_cursor, "to": min(cursor_frame + voice_frames, w_cursor + span)})
            w_cursor += span

        beat_frames = voice_frames + gap_frames
        timeline_beats.append({
            **item,
            "audioFile": f"audio/clips/{item['id']}.wav",
            "from": cursor_frame,
            "voiceFrames": voice_frames,
            "durationInFrames": beat_frames,
            "durationSec": round(dur_sec, 2),
            "words": words,
        })
        print(f"{item['id']}: {dur_sec:.2f}s ({voice_frames} frames) -> start {cursor_frame}")
        cursor_frame += beat_frames

    # El primer beat cubre desde frame 0 para que no haya pantalla negra en los primeros 6 frames
    if timeline_beats:
        first_shift = timeline_beats[0]["from"]
        timeline_beats[0]["sceneFrom"] = 0
        timeline_beats[0]["sceneDuration"] = timeline_beats[0]["durationInFrames"] + first_shift
        for b in timeline_beats[1:]:
            b["sceneFrom"] = b["from"]
            b["sceneDuration"] = b["durationInFrames"]

    payload = {
        "fps": FPS,
        "totalFrames": cursor_frame,
        "totalSeconds": round(cursor_frame / FPS, 2),
        "voice": voice_id,
        "hasMusic": has_music,
        "hasWhoosh": has_whoosh,
        "hasPop": has_pop,
        "beats": timeline_beats,
    }
    TIMELINE_OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Timeline listo: {cursor_frame} frames ({payload['totalSeconds']}s) con {voice_id}")


if __name__ == "__main__":
    main()
