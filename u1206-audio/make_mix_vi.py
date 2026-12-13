import wave
from pathlib import Path
import numpy as np

OUT_DIR = Path(__file__).parent
VOICE_PATH = OUT_DIR / "voice_vi.wav"
MIX_PATH = OUT_DIR / "mix_vi.wav"


def main():
    with wave.open(str(VOICE_PATH), "rb") as wf:
        sr = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    voice = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    n = len(voice)
    t = np.arange(n, dtype=np.float32) / sr

    # Subtle quirky bass/march pulse (110 Hz / 82.4 Hz) + soft tick
    bpm = 112.0
    beat_len = 60.0 / bpm
    beat_idx = np.floor(t / beat_len).astype(np.int32)
    beat_phase = (t % beat_len) / beat_len
    notes = np.array([110.0, 110.0, 130.81, 98.0, 110.0, 110.0, 146.83, 130.81], dtype=np.float32)
    freq = notes[beat_idx % len(notes)]
    bass_env = np.exp(-beat_phase * 7.0)
    music = 0.08 * bass_env * np.sin(2.0 * np.pi * freq * t)

    # Light snare/tick on off-beats
    rng = np.random.default_rng(42)
    noise = rng.normal(0.0, 1.0, n).astype(np.float32)
    tick_env = np.exp(-beat_phase * 32.0) * (beat_idx % 2 == 1)
    music += 0.025 * tick_env * noise

    # SFX: Valve spin whoosh (23.7s), Water blast (26.67s), Soda pop (42.67s)
    sfx = np.zeros(n, dtype=np.float32)
    # Water blast at 26.67s
    b0 = int(26.67 * sr)
    b1 = min(n, b0 + int(1.6 * sr))
    if b1 > b0:
        bt = np.arange(b1 - b0, dtype=np.float32) / sr
        sfx[b0:b1] += 0.32 * np.exp(-bt * 2.2) * noise[b0:b1]
    # Soda pop at 42.67s
    p0 = int(42.67 * sr)
    p1 = min(n, p0 + int(0.35 * sr))
    if p1 > p0:
        pt = np.arange(p1 - p0, dtype=np.float32) / sr
        sfx[p0:p1] += 0.38 * np.exp(-pt * 18.0) * np.sin(2.0 * np.pi * (420.0 - 260.0 * pt) * pt)

    # Sidechain duck music under voice
    env = np.convolve(np.abs(voice), np.ones(int(0.08 * sr), dtype=np.float32) / int(0.08 * sr), mode="same")
    duck = np.clip(1.0 - env * 3.5, 0.28, 1.0)

    mix = voice * 0.92 + music * duck + sfx
    peak = np.max(np.abs(mix))
    if peak > 0.95:
        mix = mix * (0.95 / peak)

    pcm = (np.clip(mix, -1.0, 1.0) * 32767.0).astype(np.int16)
    with wave.open(str(MIX_PATH), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    print(f"Created {MIX_PATH} ({n / sr:.2f}s @ {sr}Hz)")


if __name__ == "__main__":
    main()
