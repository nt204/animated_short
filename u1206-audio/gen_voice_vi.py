import base64
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path
import numpy as np

# Beat start times (seconds) aligned to our 10 rendered shots in story.ts (TOTAL = 64.70s)
VI_BEATS = [
    ("hook", 0.0, "Một trong những tàu ngầm tiên tiến nhất của Đức Quốc xã đã bị đánh chìm vì... một cái bồn cầu."),
    ("setting", 4.9, "Tháng 4 năm 1945, ngoài khơi Scotland, tàu ngầm U-1206 sở hữu hệ thống vệ sinh hiện đại, cho phép thủy thủ đi vệ sinh ngay cả khi lặn sâu."),
    ("irony", 15.85, "Công nghệ rất xịn. Chỉ hơi khó sử dụng."),
    ("setup", 19.6, "Thuyền trưởng đi vệ sinh. Hệ thống xả quá phức tạp. Một thủy thủ được gọi đến hỗ trợ và van xả bị mở sai."),
    ("snap", 26.6, "Nước biển lập tức phun ngược vào trong tàu!"),
    ("luckily", 30.1, "May mắn là họ vẫn còn khả năng nổi lên."),
    ("unluckily", 32.7, "Xui xẻo là nước biển đã tràn xuống khoang ắc quy, giải phóng khí clo cực độc."),
    ("analogy", 39.4, "Hãy tưởng tượng bạn mở một chai nước có ga vừa bị lắc mạnh, nhưng lần này, thứ tạo áp suất là cả một đại dương đang ép từ bên ngoài."),
    ("consequence", 47.2, "U-1206 buộc phải nổi lên, bị máy bay tuần tra phát hiện và cuối cùng phải tự đánh chìm."),
    ("twist", 57.4, "Chuyến tuần tra đầu tiên cũng là chuyến cuối cùng, chỉ vì một chiếc bồn cầu hiện đại đến mức cần cả chuyên gia mới xả được."),
]

OUT_DIR = Path(__file__).parent
TMP_DIR = OUT_DIR / "tmp_vi"
TMP_DIR.mkdir(exist_ok=True)
ENV_PATH = OUT_DIR.parent / ".env"


def load_api_key() -> str:
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip()
    return os.environ.get("GEMINI_API_KEY", "")


def gemini_tts(api_key: str, text: str, out_raw_wav: Path, voice_name: str = "Puck"):
    models = ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]
    prompt = f"Đọc bằng tiếng Việt tự nhiên, nhịp nhanh gọn, giọng kể chuyện hơi tỉnh rụi hài hước (không đọc thêm lời dẫn): {text}"
    payload = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice_name}}
            },
        },
    }).encode("utf-8")
    data = None
    for m in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={api_key}"
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=35) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except (urllib.error.HTTPError, TimeoutError, Exception) as e:
            print(f"  {m} error ({e}), trying fallback model...")
            continue
    if data is None:
        raise RuntimeError("All TTS models rate limited")
    b64 = data["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
    pcm = base64.b64decode(b64)
    # Gemini TTS outputs L16 PCM at 24000 Hz mono
    with wave.open(str(out_raw_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(pcm)


def main():
    api_key = load_api_key()
    sr = 48000
    total_s = 64.70
    canvas = np.zeros(int(total_s * sr), dtype=np.float32)

    for idx, (beat_id, t_start, text) in enumerate(VI_BEATS):
        raw_p = TMP_DIR / f"{idx:02d}_{beat_id}_24k.wav"
        clean_p = TMP_DIR / f"{idx:02d}_{beat_id}_48k.wav"
        if not raw_p.exists():
            gemini_tts(api_key, text, raw_p, voice_name="Puck")

        # Trim silence and convert to 48kHz
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(raw_p), "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse", "-ar", str(sr), "-ac", "1", "-sample_fmt", "s16", str(clean_p)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        with wave.open(str(clean_p), "rb") as wf:
            arr = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

        # Check max available slot before next beat
        next_t = VI_BEATS[idx + 1][1] - 0.15 if idx + 1 < len(VI_BEATS) else total_s - 0.1
        max_len = max(1.0, next_t - t_start)
        dur = len(arr) / sr
        if dur > max_len:
            tempo = min(1.35, dur / max_len)
            fit_p = TMP_DIR / f"{idx:02d}_{beat_id}_fit.wav"
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(clean_p), "-af", f"atempo={tempo:.3f}", "-ar", str(sr), "-ac", "1", "-sample_fmt", "s16", str(fit_p)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            with wave.open(str(fit_p), "rb") as wf:
                arr = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
            dur = len(arr) / sr

        pos = int(t_start * sr)
        end = min(len(canvas), pos + len(arr))
        canvas[pos:end] += arr[: end - pos]
        print(f"  {beat_id:12s}: {t_start:5.2f}s -> {t_start + dur:5.2f}s (slot {max_len:4.2f}s)")

    voice_vi_p = OUT_DIR / "voice_vi.wav"
    pcm_out = (np.clip(canvas, -1.0, 1.0) * 32767.0).astype(np.int16)
    with wave.open(str(voice_vi_p), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm_out.tobytes())
    print(f"Saved {voice_vi_p}")


if __name__ == "__main__":
    main()
