"""대조 테스트 픽스처를 만든다: 합성 음성 WAV와, 원본 Python 분석 결과.

    uv run --with praat-parselmouth==0.4.7 --with numpy scripts/gen_fixtures.py

x86_64 Python으로 돌린다(Apple Silicon에서는 `-p cpython-3.12-macos-x86_64` 추가).
arm64 빌드는 FMA 반올림 때문에 프레임 중심이 샘플 경계에 걸리는 44.1 kHz에서
한 샘플 어긋난 값을 낸다. 운영하던 Streamlit Cloud도 x86_64였다.

기준값은 legacy/streamlit/analysis.py가 직접 계산한다. 인자로 WAV 경로를 주면
픽스처를 쓰지 않고 그 파일들의 결과만 JSON으로 출력한다(로컬 확인용).
"""

import json
import re
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "test" / "fixtures"
sys.path.insert(0, str(ROOT / "legacy" / "streamlit"))

import analysis  # noqa: E402

# 나이 추정의 난수를 상한으로 고정해 결과를 재현할 수 있게 한다.
analysis.random.randint = lambda low, high: high

PASSAGE = "안녕하세요, 오늘 날씨가 정말 화창하고 좋네요."
NUMBERS = [
    "mean_pitch", "mean_f1", "mean_f2", "female_ratio", "male_ratio", "estimated_age", "mean_hnr",
    "articulation_score", "clarity_score", "jitter", "shimmer", "jitter_score", "shimmer_score",
    "speech_rate", "condition_score",
]
LABELS = {
    "tone": "tone_eval", "karaoke": "karaoke_rec", "clarity_label": "clarity_label",
    "speed_label": "speed_label", "condition_label": "condition_label",
}

VOWELS = {"a": (800, 1300, 2600), "i": (300, 2200, 3000), "u": (350, 850, 2400), "e": (500, 1900, 2600), "o": (450, 850, 2600)}


def resonator(x, freq, bandwidth, rate):
    r = np.exp(-np.pi * bandwidth / rate)
    b1, b2 = 2 * r * np.cos(2 * np.pi * freq / rate), -r * r
    y = np.zeros(len(x) + 2)
    for i, v in enumerate(x):
        y[i + 2] = (1 - b1 - b2) * v + b1 * y[i + 1] + b2 * y[i]
    return y[2:]


def synth(rate, vowels, f0, seconds, jitter=0.0, shimmer=0.0, noise=0.0, scale=1.0, gap=0.08, seed=1):
    """흔들림이 있는 성문 펄스열을 모음 공명기로 거른 음성. 모음 사이에는 무성 구간을 둔다."""
    rng = np.random.default_rng(seed)
    out = [np.zeros(int(0.1 * rate))]
    for index, vowel in enumerate(vowels):
        n = int(seconds * rate)
        source = np.zeros(n)
        t = 0.0
        while t < seconds - 0.02:
            pitch = f0[0] + (f0[1] - f0[0]) * (index + t / seconds) / len(vowels)
            period = (1 + jitter * rng.standard_normal()) / pitch
            amp = 1 + shimmer * rng.standard_normal()
            open_n = int(0.6 * period * rate)
            start = int(t * rate)
            phase = np.arange(open_n) / open_n
            pulse = amp * (2 * phase - 3 * phase**2)
            stop = min(n, start + open_n)
            source[start:stop] += pulse[: stop - start]
            t += period
        source += noise * rng.standard_normal(n)
        voice = source
        for freq, bandwidth in zip(VOWELS[vowel], (80, 100, 160)):
            voice = resonator(voice, freq * scale, bandwidth, rate)
        ramp = np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / (0.02 * rate))
        out += [voice * ramp / np.max(np.abs(voice)), 0.002 * rng.standard_normal(int(gap * rate))]
    voice = np.concatenate(out)
    # 완전한 디지털 무음에서는 포먼트가 반올림 오차만으로 정해진다. 마이크처럼 바닥 잡음을 둔다.
    return voice + 0.001 * rng.standard_normal(len(voice))


CASES = {
    "male_low": dict(rate=16000, vowels="aiueo", f0=(115, 95), seconds=0.3, jitter=0.004, shimmer=0.03, noise=0.01, seed=1),
    "female_clear": dict(rate=44100, vowels="aeo", f0=(230, 205), seconds=0.3, jitter=0.002, shimmer=0.02, noise=0.003, scale=1.15, seed=2),
    "mid_rough": dict(rate=22050, vowels="aoie", f0=(165, 150), seconds=0.3, jitter=0.025, shimmer=0.12, noise=0.12, scale=1.05, seed=3),
    "child_high": dict(rate=48000, vowels="ai", f0=(290, 310), seconds=0.3, jitter=0.004, shimmer=0.03, noise=0.01, scale=1.3, seed=4),
    "quiet": dict(rate=16000, vowels="au", f0=(140, 130), seconds=0.3, jitter=0.005, shimmer=0.03, noise=0.01, seed=5, gain=0.002),
}


def write_wav(path, samples, rate):
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes((np.clip(samples, -1, 1) * 32767).round().astype("<i2").tobytes())


def expected(path):
    result = analysis.analyze_voice(Path(path).read_bytes(), PASSAGE, "테스트")
    if result is None:
        return None
    strip = lambda s: re.sub(r"[^\w\s()~:/.,가-힣-]", "", s).strip()  # 이모지는 화면에서 쓰지 않는다
    return {
        **{key: float(result[key]) for key in NUMBERS},
        **{key: strip(result[source]) for key, source in LABELS.items()},
        "pitch": [None if np.isnan(v) else float(v) for v in result["pitch_values"]],
        "formant_count": len(result["f1_list"]),
    }


if __name__ == "__main__":
    if sys.argv[1:]:
        print(json.dumps({p: expected(p) for p in sys.argv[1:]}, ensure_ascii=False))
        sys.exit()
    FIXTURES.mkdir(parents=True, exist_ok=True)
    cases = {}
    for name, options in CASES.items():
        gain = options.pop("gain", 0.6)
        path = FIXTURES / f"{name}.wav"
        write_wav(path, synth(**options) * gain, options["rate"])
        cases[name] = expected(path)
        print(name, {k: round(cases[name][k], 3) for k in ("mean_pitch", "mean_f1", "mean_f2", "jitter", "shimmer", "mean_hnr")})
    (FIXTURES / "expected.json").write_text(
        json.dumps({"passage": PASSAGE, "cases": cases}, ensure_ascii=False, indent=1) + "\n"
    )
