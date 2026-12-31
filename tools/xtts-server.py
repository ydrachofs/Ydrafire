#!/usr/bin/env python3
"""Servico local de voz clonada da Yuna (XTTS v2), gratis e open-source.

Roda JUNTO do bot (ex.: mesmo Colab, de preferencia com GPU) e expoe HTTP
so local: o bot chama via XTTS_URL no .env (ex.: http://127.0.0.1:8020).
Sem XTTS_URL o bot usa a voz de antes (Gemini/Google) — nada quebra.

Privacidade: a amostra/referencia da voz NAO vai pro repo publico. Ela fica
no host, em data/voice-clone/ref*.wav (trechos limpos de 6-15s, wav mono).
Sem referencia, /tts responde 503 e o bot cai pro fallback sozinho.

Uso:
  pip install coqui-tts   # baixa torch + modelo XTTS v2 (~1,9 GB) no 1o uso
  python3 tools/xtts-server.py

Env opcionais: XTTS_HOST (127.0.0.1), XTTS_PORT (8020),
XTTS_DEVICE (cuda|cpu; padrao: cuda se houver), XTTS_REF_DIR
(data/voice-clone), XTTS_CACHE_DIR (data/voice-cache-xtts).
Requer ffmpeg no PATH pra converter pra OGG/Opus (nota de voz WhatsApp).

API:
  GET  /health -> {"ok": true, "refs": n, "device": "..."}
  POST /tts {"text": "..."} -> audio/ogg (opus), cache por hash do texto
"""
import hashlib
import json
import os
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("COQUI_TOS_AGREED", "1")

ROOT = Path(__file__).resolve().parent.parent
REF_DIR = Path(os.environ.get("XTTS_REF_DIR", ROOT / "data" / "voice-clone"))
CACHE_DIR = Path(os.environ.get("XTTS_CACHE_DIR", ROOT / "data" / "voice-cache-xtts"))
HOST = os.environ.get("XTTS_HOST", "127.0.0.1")
PORT = int(os.environ.get("XTTS_PORT", "8020"))

_lock = threading.Lock()  # XTTS nao e thread-safe: 1 geracao por vez
_tts = None
_device = None


def refs():
    return sorted(str(p) for p in REF_DIR.glob("ref*.wav"))


def load_model():
    global _tts, _device
    if _tts is not None:
        return _tts
    import torch
    import torchaudio

    # torchcodec quebra em algumas VMs: le/grava wav via soundfile.
    try:
        import soundfile as sf

        def _load(path, *a, **k):
            data, sr = sf.read(path, dtype="float32", always_2d=True)
            return torch.from_numpy(data.T.copy()), sr

        def _save(path, tensor, sr, *a, **k):
            sf.write(path, tensor.detach().cpu().numpy().T, sr)

        torchaudio.load, torchaudio.save = _load, _save
    except Exception:
        pass
    from TTS.api import TTS

    _device = os.environ.get("XTTS_DEVICE") or ("cuda" if torch.cuda.is_available() else "cpu")
    _tts = TTS("tts_models/multilingual/multi-dataset/xtts_v2", progress_bar=False).to(_device)
    return _tts


def chunks(text, limit=220):
    parts, cur = [], ""
    for piece in re.split(r"(?<=[.!?…])\s+|(?<=,)\s+", text):
        if cur and len(cur) + len(piece) + 1 > limit:
            parts.append(cur)
            cur = piece
        else:
            cur = f"{cur} {piece}".strip()
    if cur:
        parts.append(cur)
    return parts or [text]


def synthesize(text):
    """Retorna bytes OGG/Opus, com cache em disco por hash do texto."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(text.strip().lower().encode()).hexdigest()
    cached = CACHE_DIR / f"{key}.ogg"
    if cached.exists() and cached.stat().st_size:
        return cached.read_bytes()
    ref = refs()
    if not ref:
        raise FileNotFoundError(f"sem referencia em {REF_DIR}/ref*.wav")
    with _lock:
        if cached.exists() and cached.stat().st_size:
            return cached.read_bytes()
        tts = load_model()
        wavs = []
        for i, part in enumerate(chunks(text)):
            wav = CACHE_DIR / f"{key}-{i}.wav"
            tts.tts_to_file(
                text=part, speaker_wav=ref, language="pt", file_path=str(wav),
                temperature=0.75, repetition_penalty=2.0, speed=1.0,
            )
            wavs.append(wav)
        tmp = CACHE_DIR / f"{key}.tmp.ogg"
        if len(wavs) == 1:
            cmd = ["ffmpeg", "-y", "-i", str(wavs[0])]
        else:
            lst = CACHE_DIR / f"{key}.txt"
            lst.write_text("".join(f"file '{w.name}'\n" for w in wavs))
            cmd = ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst)]
        subprocess.run(
            cmd + ["-c:a", "libopus", "-b:a", "32k", "-ar", "48000", "-ac", "1", str(tmp)],
            check=True, capture_output=True, timeout=120,
        )
        tmp.replace(cached)
        for w in wavs:
            w.unlink(missing_ok=True)
        return cached.read_bytes()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"ok": True, "refs": len(refs()), "device": _device})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/tts":
            return self._json(404, {"error": "not found"})
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 64_000)
            data = json.loads(self.rfile.read(length) or b"{}")
            text = str(data.get("text") or "").strip()[:600]
            if not text:
                return self._json(400, {"error": "text vazio"})
            audio = synthesize(text)
        except FileNotFoundError as e:
            return self._json(503, {"error": str(e)})
        except Exception as e:  # bot trata qualquer erro com fallback
            return self._json(500, {"error": str(e)[:200]})
        self.send_response(200)
        self.send_header("Content-Type", "audio/ogg; codecs=opus")
        self.send_header("Content-Length", str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)


if __name__ == "__main__":
    print(f"[xtts] http://{HOST}:{PORT} refs={len(refs())} dir={REF_DIR}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
