"""Generate natural Amharic bingo callout MP3s (neural human voices).

Uses Microsoft Edge neural TTS (Ameha / Mekdes) trained on real speakers,
with a slower rate and a spoken pause between letter and number.
Output is re-encoded to 64 kbps MP3 for fast mobile playback.
"""
from __future__ import annotations

import asyncio
import shutil
import subprocess
from pathlib import Path

import edge_tts

OUT_DIR = Path(__file__).resolve().parent

VOICES = {
    "male": "am-ET-AmehaNeural",
    "female": "am-ET-MekdesNeural",
}

# Slightly slower than default — clearer and less robotic for bingo halls.
NATURAL_RATE = "-12%"
NATURAL_PITCH = "+0Hz"
EVENT_WIN_RATE = "-5%"
EVENT_OUT_RATE = "-10%"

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

LETTERS = {
    "B": "ቢ",
    "I": "አይ",
    "N": "ኤን",
    "G": "ጂ",
    "O": "ኦ",
}

# Game event phrases (spoken naturally).
EVENTS = {
    "bingo": ("ቢንጎ! አሸንፈሃል!", EVENT_WIN_RATE),
    "out": ("ውጣ! ከጨዋታ ወጥተዋል!", EVENT_OUT_RATE),
}


def number_to_amharic(n: int) -> str:
    if n < 1 or n > 75:
        raise ValueError(n)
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
    if 1 <= n <= 15:
        return "B"
    if 16 <= n <= 30:
        return "I"
    if 31 <= n <= 45:
        return "N"
    if 46 <= n <= 60:
        return "G"
    return "O"


def letter_number_phrase(letter_am: str, number_am: str) -> str:
    """Letter, comma pause, then number — how callers speak in halls."""
    return f"{letter_am}፣ {number_am}"


MP3_BITRATE = "64k"


def compress_mp3(src: Path, dest: Path) -> None:
    """Re-encode to 64 kbps mono MP3 — smaller files, faster fetch on mobile."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        if src != dest:
            shutil.move(str(src), str(dest))
        return
    tmp = dest.with_suffix(".tmp.mp3")
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-ac",
            "1",
            "-ar",
            "22050",
            "-b:a",
            MP3_BITRATE,
            "-map_metadata",
            "-1",
            str(tmp),
        ],
        check=True,
        capture_output=True,
    )
    tmp.replace(dest)
    if src != dest and src.exists():
        src.unlink()


async def synthesize(
    text: str,
    voice: str,
    path: Path,
    *,
    rate: str = NATURAL_RATE,
    force: bool = False,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not force and path.exists() and path.stat().st_size > 1000:
        return
    raw = path.with_suffix(".raw.mp3")
    last_err: Exception | None = None
    for attempt in range(1, 6):
        try:
            communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=NATURAL_PITCH)
            await communicate.save(str(raw))
            compress_mp3(raw, path)
            return
        except Exception as err:  # noqa: BLE001 — network blips from edge-tts
            last_err = err
            await asyncio.sleep(min(2 * attempt, 8))
        finally:
            if raw.exists():
                raw.unlink(missing_ok=True)
    raise RuntimeError(f"Failed to synthesize {path.name}: {last_err}") from last_err


async def generate_voice(gender: str, voice_id: str, *, force: bool = False) -> list[str]:
    voice_dir = OUT_DIR / gender
    voice_dir.mkdir(parents=True, exist_ok=True)
    manifest: list[str] = []

    for letter, am in LETTERS.items():
        path = voice_dir / f"{letter}.mp3"
        print(f"[{gender}] {letter}", flush=True)
        await synthesize(am, voice_id, path, force=force)
        manifest.append(f"{gender}\t{letter}\t{am}\t{gender}/{letter}.mp3")

    for n in range(1, 76):
        letter = letter_for_number(n)
        letter_am = LETTERS[letter]
        number_am = number_to_amharic(n)
        phrase = letter_number_phrase(letter_am, number_am)
        path = voice_dir / f"{letter}{n}.mp3"
        print(f"[{gender}] {letter}{n}", flush=True)
        await synthesize(phrase, voice_id, path, force=force)
        manifest.append(f"{gender}\t{letter}{n}\t{phrase}\t{gender}/{letter}{n}.mp3")

        num_path = voice_dir / f"{n}.mp3"
        await synthesize(number_am, voice_id, num_path, force=force)
        manifest.append(f"{gender}\t{n}\t{number_am}\t{gender}/{n}.mp3")

    for event_id, (phrase, rate) in EVENTS.items():
        path = voice_dir / f"{event_id}.mp3"
        print(f"[{gender}] {event_id}", flush=True)
        await synthesize(phrase, voice_id, path, rate=rate, force=force)
        manifest.append(f"{gender}\t{event_id}\t{phrase}\t{gender}/{event_id}.mp3")

    return manifest


async def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    all_rows: list[str] = []
    for gender, voice_id in VOICES.items():
        rows = await generate_voice(gender, voice_id)
        all_rows.extend(rows)

    (OUT_DIR / "manifest.tsv").write_text("\n".join(all_rows) + "\n", encoding="utf-8")
    print(f"Done. Files in {OUT_DIR}", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
