# 前橋ゆかりの地散歩 BGM（オリジナル・プログラムで合成）
# ニ長調のヨナ抜き音階、72BPM、16小節でつながるループ
import numpy as np, subprocess, wave
SR = 32000; BPM = 72; BEAT = 60 / BPM; BAR = BEAT * 4; NB = 16; L = int(SR * BAR * NB)
rng = np.random.default_rng(7)
out = np.zeros(L + SR * 6, np.float32)
def hz(m): return 440 * 2 ** ((m - 69) / 12)
def put(sig, t, gain=1.0, pan=0.0):
    i = int(t * SR); out[i:i + len(sig)] += sig * gain
def pluck(m, dur=2.6, bright=1.0):   # 箏のような撥弦
    f = hz(m); t = np.arange(int(dur * SR)) / SR; s = np.zeros_like(t)
    for k in range(1, 9):
        a = (1 / k ** 1.25) * (1 if k % 2 else .75) * (bright if k > 2 else 1)
        s += a * np.sin(2 * np.pi * f * k * t * (1 + .0007 * k)) * np.exp(-t * (1.6 + .9 * k))
    att = np.minimum(1, t / .004); s *= att
    s += .12 * rng.standard_normal(len(t)) * np.exp(-t * 90)  # 爪の音
    return s * .28
def pad(ms, dur):                    # やわらかい和音
    t = np.arange(int(dur * SR)) / SR; s = np.zeros_like(t)
    for m in ms:
        for d in (-.06, .05):
            f = hz(m + d * 0); s += np.sin(2 * np.pi * f * (1 + d / 100) * t) + .18 * np.sin(2 * np.pi * 2 * f * t)
    env = np.minimum(1, t / 1.2) * np.minimum(1, (dur - t) / 1.0); env = np.clip(env, 0, 1)
    return s * env * .045
def bass(m, dur):
    t = np.arange(int(dur * SR)) / SR
    return (np.sin(2 * np.pi * hz(m) * t) + .25 * np.sin(4 * np.pi * hz(m) * t)) * np.exp(-t * 1.3) * np.minimum(1, t / .02) * .2
def bell(m):
    t = np.arange(int(4 * SR)) / SR; f = hz(m)
    return (np.sin(2 * np.pi * f * t) + .4 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 2) + .2 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 4)) * np.exp(-t * 1.1) * .07
# 和音（ルートのMIDI番号と構成音）
D, Bm, G, A, Fm = (50, [62, 66, 69]), (47, [59, 62, 66]), (43, [59, 62, 67]), (45, [57, 61, 64]), (42, [57, 61, 66])
prog = [D, Bm, G, A, D, Fm, G, A, Bm, G, D, A, G, A, D, D]
# 旋律（ニ長調ヨナ抜き：D E F# A B）。8分音符の格子、None は休み、数字はMIDI
mel = [
 [74, None, 76, None, 78, None, 76, 74], [71, None, None, 74, 76, None, None, None],
 [74, None, 71, None, 69, None, 71, None], [69, None, None, None, 66, None, 69, None],
 [74, None, 76, None, 78, None, 81, None], [78, None, None, 76, 73, None, None, None],
 [71, None, 74, None, 76, None, 74, 71], [69, None, None, None, None, None, None, None],
 [78, None, 76, None, 74, None, 76, None], [74, None, None, 71, 74, None, None, None],
 [78, None, 81, None, 83, None, 81, 78], [76, None, None, None, 73, None, 76, None],
 [74, None, 71, None, 74, None, 76, None], [78, None, 76, None, 73, None, 69, None],
 [74, None, None, None, 69, None, 71, None], [74, None, None, None, None, None, None, None],
]
for b, ((r, ch), ml) in enumerate(zip(prog, mel)):
    t0 = b * BAR
    put(pad(ch, BAR + 1.0), t0)
    put(bass(r, BEAT * 2), t0); put(bass(r + 12 if r < 45 else r, BEAT * 2), t0 + BEAT * 2, .7)
    arp = [ch[0] - 12, ch[1] - 12, ch[2] - 12, ch[1] - 12]
    for k in range(8):  # 伴奏の分散和音（小さく）
        put(pluck(arp[k % 4], 1.6, .6), t0 + k * BEAT / 2 + rng.uniform(0, .008), .32)
    for k, m in enumerate(ml):
        if m: put(pluck(m, 2.8), t0 + k * BEAT / 2 + rng.uniform(0, .01), .9 if b >= 4 else .7)
    if b % 4 == 0: put(bell(86 if b % 8 == 0 else 81), t0, 1)
# 残響
ir_t = np.arange(int(2.8 * SR)) / SR
ir = rng.standard_normal(len(ir_t)) * np.exp(-ir_t * 2.4); ir[:int(.02 * SR)] *= np.linspace(0, 1, int(.02 * SR)); ir /= np.sqrt((ir ** 2).sum())
n = 1 << int(np.ceil(np.log2(len(out) + len(ir))))
wet = np.fft.irfft(np.fft.rfft(out, n) * np.fft.rfft(ir, n), n)[:len(out)].astype(np.float32)
mix = out * .82 + wet * .55
# ループ：はみ出した残響を最初に重ねる
loop = mix[:L].copy(); tail = mix[L:]; loop[:len(tail)] += tail
loop /= np.abs(loop).max() / .85
st = np.stack([loop, np.roll(loop, int(.012 * SR)) * .96], 1)  # 少し広がりを
with wave.open('/home/claude/bgm/bgm.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((st * 32767).astype(np.int16).tobytes())
print('sec', L / SR)
