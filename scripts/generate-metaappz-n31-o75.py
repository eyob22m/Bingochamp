"""Generate N31-O75 bingo callouts via MetaAppz male Achird voice.

MetaAppz Amharic TTS (https://www.metaappz.com/Tools/Amharic_Text_To_Speech):
  1 = Ameha (male, Microsoft)
  2 = Mekdes (female, Microsoft)
  3 = Achernar (female, Gemini)
  4 = Achird (male, Gemini)  <-- this pack

For each call (N31..O75) we synthesize FIVE slightly different takes
(punctuation / pacing text variants). Playback stays at 1.0x.

Usage:
  python scripts/generate-metaappz-n31-o75.py
  python scripts/generate-metaappz-n31-o75.py --force   # regenerate existing
"""
from __future__ import annotations

import argparse
import base64
import re
import sys
import time
from pathlib import Path

import requests

URL = "https://www.metaappz.com/Tools/Amharic_Text_To_Speech"
VOICE_ACHIRD = "4"
OUT_DIR = (
    Path(__file__).resolve().parents[1]
    / "frontend"
    / "public"
    / "audio"
    / "amharic"
    / "metaappz-achird"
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

# Five differentiated takes (text-only; MetaAppz has no rate control)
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


def base_text(n: int) -> str:
    letter = letter_for_number(n)
    return f"{LETTERS[letter]}፣ {number_to_amharic(n)}"


def variant_text(n: int, variant: str) -> str:
    text = base_text(n)
    letter = letter_for_number(n)
    word = number_to_amharic(n)
    if variant == "1":
        return text
    if variant == "2":
        return f"{text}።"
    if variant == "3":
        return f"{LETTERS[letter]} {word}"
    if variant == "4":
        return f"{text}!"
    # variant 5 — slightly longer caller framing (still under MetaAppz 300-char limit)
    return f"{LETTERS[letter]}፣ {word} ነው"


def stems_n31_o75() -> list[tuple[str, int]]:
    items: list[tuple[str, int]] = []
    for n in range(31, 76):
        letter = letter_for_number(n)
        items.append((f"{letter}{n}", n))
    return items


class MetaAppzClient:
    def __init__(self) -> None:
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/124.0.0.0 Safari/537.36"
                ),
                "Origin": "https://www.metaappz.com",
                "Referer": URL,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            }
        )
        self._token: str | None = None

    def refresh_token(self) -> str:
        r = self.session.get(URL, timeout=60)
        r.raise_for_status()
        m = re.search(
            r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', r.text
        )
        if not m:
            raise RuntimeError("MetaAppz antiforgery token not found")
        self._token = m.group(1)
        return self._token

    def synthesize(self, text: str, voice: str = VOICE_ACHIRD) -> bytes:
        if not self._token:
            self.refresh_token()
        assert self._token is not None

        for attempt in range(1, 5):
            r = self.session.post(
                URL,
                data={
                    "AmharicKeyboardInput": text,
                    "VoiceToUse": voice,
                    "__RequestVerificationToken": self._token,
                },
                timeout=120,
            )
            r.raise_for_status()
            body = r.text

            if "daily fair-usage limit" in body.lower():
                raise RuntimeError(
                    "MetaAppz Achird daily fair-usage limit reached. "
                    "Try again tomorrow, or use another network/IP."
                )

            # Refresh token from response for next call
            tm = re.search(
                r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', body
            )
            if tm:
                self._token = tm.group(1)

            m = re.search(
                r"src=['\"]data:audio/wav;base64,([A-Za-z0-9+/=]+)['\"]", body
            )
            if m:
                return base64.b64decode(m.group(1))

            # Token may have expired — refresh and retry
            self.refresh_token()
            time.sleep(attempt)

        raise RuntimeError(f"No audio in MetaAppz response for: {text!r}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--force", action="store_true", help="Regenerate files that already exist"
    )
    parser.add_argument(
        "--voice",
        default=VOICE_ACHIRD,
        help="MetaAppz VoiceToUse id (4=Achird male)",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    items = stems_n31_o75()
    total = len(items) * len(VARIANTS)
    print(
        f"MetaAppz male Achird (VoiceToUse={args.voice}) — "
        f"N31-O75 x 5 variants = {total} clips",
        flush=True,
    )
    print(f"Output: {OUT_DIR}", flush=True)
    print("--- spellings (base form) ---", flush=True)
    for stem, n in items:
        print(f"{stem}\t{base_text(n)}", flush=True)
    print("--- generating ---", flush=True)

    client = MetaAppzClient()
    client.refresh_token()

    done = 0
    skipped = 0
    for stem, n in items:
        for variant in VARIANTS:
            path = OUT_DIR / f"{stem}-{variant}.wav"
            text = variant_text(n, variant)
            done += 1
            if path.exists() and path.stat().st_size > 1000 and not args.force:
                print(f"[{done}/{total}] skip {path.name}", flush=True)
                skipped += 1
                if variant == "1":
                    primary = OUT_DIR / f"{stem}.wav"
                    if not primary.exists():
                        primary.write_bytes(path.read_bytes())
                continue

            print(f"[{done}/{total}] {path.name}: {text}", flush=True)
            try:
                wav = client.synthesize(text, voice=args.voice)
            except Exception as err:  # noqa: BLE001
                print(f"FAILED {path.name}: {err}", file=sys.stderr)
                print(
                    f"Progress: {done - 1 - skipped} new, {skipped} skipped, "
                    f"stopped at {path.name}",
                    flush=True,
                )
                return 1

            path.write_bytes(wav)
            if variant == "1":
                (OUT_DIR / f"{stem}.wav").write_bytes(wav)
            # Be polite to MetaAppz fair-usage
            time.sleep(1.2)

    print(f"Done. {total - skipped} new, {skipped} skipped in {OUT_DIR}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
