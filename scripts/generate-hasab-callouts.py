"""Generate Amharic bingo callouts with Hasab AI TTS.

Requires a Hasab API key:
  set HASAB_API_KEY=your_key
  python scripts/generate-hasab-callouts.py
  python scripts/generate-hasab-callouts.py --speakers Selam,Yared

Docs: https://developer.hasab.ai/api-integration/text-to-speech
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

import requests

OUT_DIR = Path(__file__).resolve().parents[1] / "frontend" / "public" / "audio" / "amharic"
DEFAULT_BASE = os.environ.get("HASAB_BASE_URL", "https://api.hasab.ai/api").rstrip("/")
DEFAULT_LANG = os.environ.get("HASAB_LANGUAGE", "amh")

# Amharic speakers from live Hasab API (GET /v1/tts/speakers)
HASAB_SPEAKERS = ["selam", "aster", "hanna", "yared", "haile", "bekele"]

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


def folder_for_speaker(speaker: str) -> str:
    return f"hasab-{speaker.strip().lower()}"


def build_jobs(*, minimal: bool = True) -> list[tuple[str, str]]:
    """Return (stem, spoken_text) jobs.

    minimal=True (default): only letter+number (B1-O75) + bingo/out — 77 clips.
    minimal=False: also standalone letters and number-only fallbacks — 157 clips.

    Hasab rejects very short phrases, so lines are slightly longer callout forms.
    """
    jobs: list[tuple[str, str]] = []
    if not minimal:
        for letter, am in LETTERS.items():
            jobs.append((letter, f"{am} ፊደል"))
    for n in range(1, 76):
        letter = letter_for_number(n)
        letter_am = LETTERS[letter]
        number_am = number_to_amharic(n)
        jobs.append((f"{letter}{n}", f"{letter_am}፣ {number_am}"))
        if not minimal:
            jobs.append((str(n), f"ቁጥር {number_am}"))
    for event_id, phrase in EVENTS.items():
        jobs.append((event_id, phrase))
    return jobs


def synthesize(
    session: requests.Session,
    *,
    text: str,
    speaker: str,
    language: str,
    base_url: str,
) -> tuple[bytes, str]:
    """Return (audio_bytes, extension without dot)."""
    url = f"{base_url}/v1/tts/synthesize"
    # Docs show both "am" and "amh"; try configured language first.
    payload = {"text": text, "language": language, "speaker_name": speaker}
    res = session.post(url, json=payload, timeout=90)
    if res.status_code >= 400 and language == "amh":
        payload["language"] = "am"
        res = session.post(url, json=payload, timeout=90)
    if res.status_code >= 400:
        detail = res.text[:200]
        raise RuntimeError(f"HTTP {res.status_code}: {detail}")
    ctype = (res.headers.get("content-type") or "").lower()
    if "application/json" in ctype:
        data = res.json()
        audio_url = data.get("audio_url") or data.get("url") or (data.get("record") or {}).get("audio_url")
        if not audio_url:
            raise RuntimeError(f"Unexpected JSON response: {data!r}")
        audio = session.get(audio_url, timeout=90)
        audio.raise_for_status()
        ext = "mp3"
        if audio_url.lower().endswith(".wav"):
            ext = "wav"
        return audio.content, ext
    if "wav" in ctype:
        return res.content, "wav"
    if "mpeg" in ctype or "mp3" in ctype:
        return res.content, "mp3"
    return res.content, "wav"


def generate_speaker(
    session: requests.Session,
    speaker: str,
    *,
    language: str,
    base_url: str,
    force: bool,
    force_stems: set[str],
    minimal: bool,
    delay_s: float,
) -> None:
    voice_dir = OUT_DIR / folder_for_speaker(speaker)
    voice_dir.mkdir(parents=True, exist_ok=True)
    jobs = build_jobs(minimal=minimal)
    print(f"\n=== {speaker} -> {voice_dir.name}/ ({len(jobs)} clips, minimal={minimal}) ===", flush=True)

    for i, (stem, text) in enumerate(jobs, 1):
        existing = None
        for ext in ("wav", "mp3", "ogg"):
            candidate = voice_dir / f"{stem}.{ext}"
            if candidate.exists() and candidate.stat().st_size > 500:
                existing = candidate
                break
        must = force or stem in force_stems
        if not must and existing is not None:
            print(f"[{i}/{len(jobs)}] skip {stem}", flush=True)
            continue
        print(f"[{i}/{len(jobs)}] {stem}: {text}", flush=True)
        last_err: Exception | None = None
        for attempt in range(1, 5):
            try:
                audio, ext = synthesize(
                    session,
                    text=text,
                    speaker=speaker,
                    language=language,
                    base_url=base_url,
                )
                # Remove other extensions for this stem
                for old_ext in ("wav", "mp3", "ogg", "webm", "m4a"):
                    old = voice_dir / f"{stem}.{old_ext}"
                    if old.exists():
                        old.unlink()
                path = voice_dir / f"{stem}.{ext}"
                path.write_bytes(audio)
                last_err = None
                break
            except Exception as err:  # noqa: BLE001
                last_err = err
                msg = str(err)
                if "402" in msg or "Not enough tokens" in msg:
                    print(
                        f"\nStopped: Hasab account out of tokens at {speaker}/{stem}.\n"
                        f"Top up tokens at https://hasab.ai then re-run — existing clips are kept.",
                        flush=True,
                    )
                    raise SystemExit(2) from err
                time.sleep(min(2 * attempt, 8))
        if last_err:
            raise RuntimeError(f"Failed {speaker}/{stem}: {last_err}") from last_err
        if delay_s > 0:
            time.sleep(delay_s)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate bingo callouts via Hasab AI")
    parser.add_argument(
        "--speakers",
        default=",".join(HASAB_SPEAKERS),
        help="Comma-separated speaker names (default: all Amharic speakers)",
    )
    parser.add_argument("--force", action="store_true", help="Overwrite existing files")
    parser.add_argument(
        "--force-stems",
        default="bingo,out",
        help="Comma-separated stems to always regenerate (default: bingo,out)",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="Also generate letter-only and number-only clips (uses more tokens)",
    )
    parser.add_argument("--delay", type=float, default=0.12, help="Delay between API calls")
    parser.add_argument("--language", default=DEFAULT_LANG, help="Hasab language code (amh or am)")
    parser.add_argument("--base-url", default=DEFAULT_BASE, help="Hasab API base URL")
    args = parser.parse_args()
    force_stems = {s.strip() for s in args.force_stems.split(",") if s.strip()}
    minimal = not args.full

    api_key = os.environ.get("HASAB_API_KEY", "").strip()
    if not api_key:
        print("Set HASAB_API_KEY first (from https://hasab.ai dashboard).", file=sys.stderr)
        return 1

    speakers = [s.strip() for s in args.speakers.split(",") if s.strip()]
    session = requests.Session()
    session.headers.update(
        {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "*/*",
        }
    )

    for speaker in speakers:
        generate_speaker(
            session,
            speaker,
            language=args.language,
            base_url=args.base_url.rstrip("/"),
            force=args.force,
            force_stems=force_stems,
            minimal=minimal,
            delay_s=args.delay,
        )

    print(f"\nDone. Files under {OUT_DIR}")
    print("Deploy audio folders, then select hasab-* voice IDs in admin Voice studio.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
