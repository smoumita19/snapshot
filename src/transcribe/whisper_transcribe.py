"""Transcribe an audio/video file locally with faster-whisper.

Usage: python whisper_transcribe.py <audio-file> [--model small] [--language en]

Prints one JSON object per line to stdout:
  {"type": "info", "language": "en", "duration": 123.4, "device": "cpu"}
  {"type": "segment", "start": 0.0, "end": 4.2, "text": "Hello"}
  {"type": "done"}
"""
import argparse
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def load_model(name):
    from faster_whisper import WhisperModel

    device = os.environ.get("WHISPER_DEVICE", "cpu")
    if device == "cuda":
        try:
            return WhisperModel(name, device="cuda", compute_type="int8_float16"), "cuda"
        except Exception as e:  # missing CUDA/cuDNN libraries: fall back to CPU
            print(f"CUDA unavailable ({e}); using CPU", file=sys.stderr)
    threads = max(1, (os.cpu_count() or 4) - 1)
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=threads), "cpu"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("audio")
    p.add_argument("--model", default="small")
    p.add_argument("--language", default=None)
    a = p.parse_args()

    model, device = load_model(a.model)
    segments, info = model.transcribe(
        a.audio,
        language=a.language or None,
        vad_filter=True,  # skip long silences
        beam_size=5,
    )
    emit({"type": "info", "language": info.language, "duration": info.duration, "device": device})
    for s in segments:
        emit({"type": "segment", "start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
    emit({"type": "done"})


if __name__ == "__main__":
    main()
