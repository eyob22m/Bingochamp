"""Generate full Amharic bingo callouts with Gemini TTS Achird (male).

Covers B1–O75 + bingo + out, FIVE takes each (385 clips + 77 primaries).

Requires GEMINI_API_KEY (or --api-key / scripts/.gemini_api_key).

Usage:
  set GEMINI_API_KEY=...
  python scripts/generate-gemini-achird-callouts.py
  python scripts/generate-gemini-achird-callouts.py --force
"""
from __future__ import annotations

import argparse
import base64
import os
import sys
import time
import wave
from pathlib import Path

import requests

OUT_DIR = (
    Path(__file__).resolve().parents[1]
    / "frontend"
    / "public"
    / "audio"
    / "amharic"
    / "metaappz-achird"
)
VOICE = "Achird"
# Prefer flash TTS; fall back if model name changes.
MODELS = (
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-pro-preview-tts",
    "gemini-3.1-flash-tts-preview",
)

ONES = {
    1: "አንድ",
    2: "ሁለት",
    3: "ሶስት",
    4: "አራት",
    5: "አምስት",
    6: "ስድስት",
    7: "ሰባት",
    8: "ስምንት",
    9: "ዘጠኝ",
}
TENS = {
    10: "አስር",
    20: "ሃያ",
    30: "ሰላሳ",
    40: "አርባ",
    50: "አምሳ",
    60: "ስልሳ",
    70: "ሰባ",
}
LETTERS = {"B": "ቢ", "I": "አይ", "N": "ኤን", "G": "ጂ", "O": "ኦ"}
EVENTS = {
    "bingo": "ቢንጎ! አሸንፈሃል!",
    "out": "ከጨዋታ ወጥተዋል!",
}

# Five differentiated takes via style prompt (Gemini TTS is controllable)
STYLE_PROMPTS = {
    "1": "Speak clearly in Amharic as a bingo hall caller:",
    "2": "Speak a bit slower and deliberate in Amharic as a bingo caller:",
    "3": "Speak with lively energy in Amharic as a bingo caller:",
    "4": "Speak warmly and clearly in Amharic as a bingo announcer:",
    "5": "Speak briskly and confidently in Amharic as a bingo caller:",
}
VARIANTS = ("1", "2", "3", "4", "5")


def number_to_amharic(n: int) -> str:
    if n < 10:
        return ONES[n]
    if n == 10:
        return TENS[10]
    if 11 <= n <= 19:
        return f"አስራ {ONES[n - 10]}"
    tens = (n // 10) * 10
    ones = n % 10
    if ones == 0:
        return TENS[tens]
    return f"{TENS[tens]} {ONES[ones]}"


def letter_for_number(n: int) -> str:
    if n <= 15:
        return "B"
    if n <= 30:
        return "I"
    if n <= 45:
        return "N"
    if n <= 60:
        return "G"
    return "O"


def base_text(stem: str) -> str:
    if stem in EVENTS:
        return EVENTS[stem]
    letter = stem[0]
    n = int(stem[1:])
    return f"{LETTERS[letter]}፣ {number_to_amharic(n)}"


def all_stems(*, from_n: int = 1, to_n: int = 75, events: bool = True) -> list[str]:
    stems: list[str] = []
    for n in range(from_n, to_n + 1):
        stems.append(f"{letter_for_number(n)}{n}")
    if events:
        stems.extend(EVENTS.keys())
    return stems


def load_api_key(cli_key: str | None) -> str:
    if cli_key and cli_key.strip():
        return cli_key.strip()
    for env_name in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_API_KEY"):
        val = os.environ.get(env_name, "").strip()
        if val:
            return val
    key_file = Path(__file__).resolve().parent / ".gemini_api_key"
    if key_file.exists():
        val = key_file.read_text(encoding="utf-8").strip()
        if val:
            return val
    raise SystemExit(
        "Missing Gemini API key.\n"
        "Set GEMINI_API_KEY, pass --api-key, or put the key in scripts/.gemini_api_key"
    )


def pcm_to_wav(pcm: bytes, *, rate: int = 24000, channels: int = 1, sample_width: int = 2) -> bytes:
    import io

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sample_width)
        wf.setframerate(rate)
        wf.writeframes(pcm)
    return buf.getvalue()


def _extract_audio_from_generate_content(payload: dict) -> bytes | None:
    try:
        parts = payload["candidates"][0]["content"]["parts"]
    except (KeyError, IndexError, TypeError):
        return None
    for part in parts:
        inline = part.get("inlineData") or part.get("inline_data")
        if not inline:
            continue
        data = inline.get("data")
        mime = (inline.get("mimeType") or inline.get("mime_type") or "").lower()
        if not data:
            continue
        raw = base64.b64decode(data)
        if "wav" in mime:
            return raw
        # Gemini TTS returns raw PCM (s16le, 24kHz)
        return pcm_to_wav(raw)
    return None


def _extract_audio_from_interactions(payload: dict) -> bytes | None:
    # interactions API: output_audio.data
    audio = payload.get("output_audio") or payload.get("outputAudio")
    if isinstance(audio, dict) and audio.get("data"):
        return pcm_to_wav(base64.b64decode(audio["data"]))
    # walk outputs
    for key in ("outputs", "output"):
        items = payload.get(key)
        if not items:
            continue
        if isinstance(items, dict):
            items = [items]
        for item in items:
            if not isinstance(item, dict):
                continue
            data = item.get("data") or (item.get("audio") or {}).get("data")
            if data:
                return pcm_to_wav(base64.b64decode(data))
    return None


class GeminiAchirdClient:
    def __init__(self, api_key: str) -> None:
        self.api_key = api_key
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        self.model: str | None = None  # lock onto first working model

    def _generate_content(self, model: str, prompt: str) -> bytes:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={self.api_key}"
        )
        body = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {
                        "prebuiltVoiceConfig": {"voiceName": VOICE}
                    }
                },
            },
        }
        r = self.session.post(url, json=body, timeout=120)
        if r.status_code in (401, 403):
            raise RuntimeError(f"Gemini auth failed: {r.text[:300]}")
        if r.status_code == 429 or "RESOURCE_EXHAUSTED" in r.text:
            raise RuntimeError(f"429 RESOURCE_EXHAUSTED: {r.text[:200]}")
        if r.status_code != 200:
            raise RuntimeError(f"{model}: HTTP {r.status_code} {r.text[:200]}")
        audio = _extract_audio_from_generate_content(r.json())
        if not audio:
            raise RuntimeError(f"{model}: no audio in response")
        return audio

    def _interactions(self, prompt: str) -> bytes:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/interactions"
            f"?key={self.api_key}"
        )
        body = {
            "model": "gemini-3.1-flash-tts-preview",
            "input": prompt,
            "response_format": {"type": "audio"},
            "generation_config": {"speech_config": [{"voice": VOICE}]},
        }
        r = self.session.post(url, json=body, timeout=120)
        if r.status_code in (401, 403):
            raise RuntimeError(f"Gemini auth failed: {r.text[:300]}")
        if r.status_code == 429 or "RESOURCE_EXHAUSTED" in r.text:
            raise RuntimeError(f"429 RESOURCE_EXHAUSTED: {r.text[:200]}")
        if r.status_code != 200:
            raise RuntimeError(f"interactions: HTTP {r.status_code} {r.text[:200]}")
        audio = _extract_audio_from_interactions(r.json())
        if not audio:
            raise RuntimeError("interactions: no audio in response")
        return audio

    def synthesize(self, spoken: str, style: str) -> bytes:
        prompt = f"{style} {spoken}"

        # Prefer locked model (one request per clip — avoids burning quota)
        if self.model:
            if self.model == "interactions":
                return self._interactions(prompt)
            return self._generate_content(self.model, prompt)

        errors: list[str] = []
        for model in MODELS:
            try:
                audio = self._generate_content(model, prompt)
                self.model = model
                print(f"  using model: {model}", flush=True)
                return audio
            except Exception as err:  # noqa: BLE001
                msg = str(err)
                errors.append(msg)
                if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
                    raise
                if "auth failed" in msg:
                    raise

        try:
            audio = self._interactions(prompt)
            self.model = "interactions"
            print("  using model: interactions", flush=True)
            return audio
        except Exception as err:  # noqa: BLE001
            errors.append(str(err))
            if "429" in str(err) or "RESOURCE_EXHAUSTED" in str(err):
                raise

        raise RuntimeError("Gemini TTS failed: " + " | ".join(errors))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-key", default=None, help="Gemini API key")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--from-n", type=int, default=1, help="First number (default 1)")
    parser.add_argument("--to-n", type=int, default=75, help="Last number (default 75)")
    parser.add_argument(
        "--no-events",
        action="store_true",
        help="Skip bingo/out clips",
    )
    parser.add_argument(
        "--sleep",
        type=float,
        default=4.0,
        help="Seconds between requests (rate limit courtesy)",
    )
    args = parser.parse_args()

    api_key = load_api_key(args.api_key)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stems = all_stems(
        from_n=args.from_n, to_n=args.to_n, events=not args.no_events
    )
    total = len(stems) * len(VARIANTS)
    print(
        f"Gemini Achird — N{args.from_n}–O{args.to_n}"
        f"{'' if args.no_events else ' + bingo/out'} × 5 = {total} clips",
        flush=True,
    )
    print(f"Output: {OUT_DIR}", flush=True)
    print("--- spellings ---", flush=True)
    for stem in stems:
        print(f"{stem}\t{base_text(stem)}", flush=True)
    print("--- generating ---", flush=True)

    client = GeminiAchirdClient(api_key)
    done = 0
    skipped = 0
    created = 0

    for stem in stems:
        spoken = base_text(stem)
        for variant in VARIANTS:
            path = OUT_DIR / f"{stem}-{variant}.wav"
            done += 1
            if path.exists() and path.stat().st_size > 1000 and not args.force:
                print(f"[{done}/{total}] skip {path.name}", flush=True)
                skipped += 1
                if variant == "1":
                    primary = OUT_DIR / f"{stem}.wav"
                    if not primary.exists():
                        primary.write_bytes(path.read_bytes())
                continue

            style = STYLE_PROMPTS[variant]
            print(f"[{done}/{total}] {path.name}: {spoken}", flush=True)
            wav: bytes | None = None
            for attempt in range(1, 12):
                try:
                    wav = client.synthesize(spoken, style)
                    break
                except Exception as err:  # noqa: BLE001
                    msg = str(err)
                    if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "quota" in msg.lower():
                        wait = min(90, 8 * attempt)
                        print(f"  rate-limited, sleep {wait}s…", flush=True)
                        time.sleep(wait)
                        continue
                    if attempt >= 11:
                        print(f"FAILED {path.name}: {err}", file=sys.stderr)
                        print(
                            f"Progress: {created} new, {skipped} skipped, "
                            f"stopped at {path.name}",
                            flush=True,
                        )
                        return 1
                    time.sleep(min(30, attempt * 2))
            if wav is None:
                print(f"FAILED {path.name}: exhausted retries", file=sys.stderr)
                return 1

            path.write_bytes(wav)
            if variant == "1":
                (OUT_DIR / f"{stem}.wav").write_bytes(wav)
            created += 1
            time.sleep(args.sleep)

    print(
        f"Done. {created} new, {skipped} skipped in {OUT_DIR} (model={client.model})",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
