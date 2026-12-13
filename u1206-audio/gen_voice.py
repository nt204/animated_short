import json
import subprocess
import wave
from pathlib import Path

BEATS = [
    ("hook", "One of Nazi Germany's most advanced submarines was sunk by... a toilet.", 0.55),
    ("setting", "In April 1945, off the coast of Scotland, the U-1206 carried a brand-new high-pressure toilet designed to flush even deep underwater.", 0.35),
    ("irony1", "The engineering was brilliant.", 0.25),
    ("irony2", "The instructions were a nightmare.", 0.35),
    ("setup1", "The captain needed to go.", 0.20),
    ("setup2", "The valves were too complicated.", 0.20),
    ("setup3", "A crewman came to help, and opened the wrong valve.", 0.30),
    ("snap", "Seawater blasted straight back into the submarine!", 0.50),
    ("luckily", "Luckily, they could still surface.", 0.30),
    ("unluckily", "Unluckily, the seawater flooded straight into the batteries beneath the floor, releasing lethal chlorine gas.", 0.40),
    ("analogy", "Imagine shaking a bottle of soda and popping the cap, except this time, the pressure outside was the entire Atlantic Ocean.", 0.40),
    ("consequence", "Suffocating inside, U-1206 was forced to surface into enemy waters, spotted by patrol planes, and scuttled by its own crew.", 0.35),
    ("twist", "Its very first patrol became its last, all because a toilet was so advanced it took an engineer just to flush it.", 0.40),
]

OUT_DIR = Path(__file__).parent
TMP_DIR = OUT_DIR / "tmp_beats"
TMP_DIR.mkdir(exist_ok=True)
WAV_PATH = OUT_DIR / "voice.wav"
WORDS_PATH = OUT_DIR / "words.json"


def wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def main():
    sr = 48000
    all_pcm = bytearray()
    words = []
    t_cursor = 0.0

    for idx, (beat_id, text, pause_after) in enumerate(BEATS):
        aiff_p = TMP_DIR / f"{idx:02d}_{beat_id}.aiff"
        wav_p = TMP_DIR / f"{idx:02d}_{beat_id}.wav"
        subprocess.run(["say", "-v", "Daniel", "-r", "182", "-o", str(aiff_p), text], check=True)
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(aiff_p), "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse", "-ar", str(sr), "-ac", "1", "-sample_fmt", "s16", str(wav_p)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        dur = wav_duration(wav_p)
        with wave.open(str(wav_p), "rb") as wf:
            all_pcm.extend(wf.readframes(wf.getnframes()))

        raw_words = text.split()
        weights = [max(2, len(w.strip(".,!?—"))) for w in raw_words]
        total_w = sum(weights)
        wt = t_cursor
        for w, wt_len in zip(raw_words, weights):
            wd = dur * (wt_len / total_w)
            words.append({
                "beat": beat_id,
                "word": w,
                "t0": round(wt, 3),
                "t1": round(wt + wd, 3),
            })
            wt += wd

        t_cursor += dur
        silence_frames = int(pause_after * sr)
        all_pcm.extend(b"\x00\x00" * silence_frames)
        t_cursor += pause_after

    with wave.open(str(WAV_PATH), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(bytes(all_pcm))

    WORDS_PATH.write_text(json.dumps(words, indent=2), encoding="utf-8")
    print(f"Generated voice.wav: {t_cursor:.2f}s ({int(t_cursor * 30)} frames @ 30fps), {len(words)} words")
    for beat_id in ["hook", "setting", "irony1", "irony2", "setup1", "setup2", "setup3", "snap", "luckily", "unluckily", "analogy", "consequence", "twist"]:
        bw = [w for w in words if w["beat"] == beat_id]
        if bw:
            print(f"  {beat_id:12s}: {bw[0]['t0']:5.2f}s -> {bw[-1]['t1']:5.2f}s  (f={int(bw[0]['t0']*30):4d}..{int(bw[-1]['t1']*30):4d})")


if __name__ == "__main__":
    main()
