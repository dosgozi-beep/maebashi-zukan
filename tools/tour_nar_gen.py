# ツアー案内の合成（青山龍星・ダビデ動画と同じ設定）＋読み辞書
import sys, os, io, json, wave, runpy, glob, tempfile
from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile, UserDict
from voicevox_core import UserDictWord
sys.path.insert(0, '/home/claude/nar_tour'); from udict import WORDS
V = os.path.expanduser('~/vv')
ort = Onnxruntime.load_once(filename=sorted(glob.glob(V + '/**/libvoicevox_onnxruntime.so*', recursive=True))[-1])
ojt = OpenJtalk(glob.glob(V + '/**/open_jtalk_dic_utf_8-1.11', recursive=True)[0])
ud = UserDict()
for s, p, a in WORDS: ud.add_word(UserDictWord(surface=s, pronunciation=p, accent_type=a, word_type='PROPER_NOUN', priority=9))
ojt.use_user_dict(ud)
syn = Synthesizer(ort, ojt, cpu_num_threads=os.cpu_count() or 4)
with VoiceModelFile.open(glob.glob(V + '/**/vvms/15.vvm', recursive=True)[0]) as m: syn.load_voice_model(m)
ST = {'N': (13, 0.93, -0.02, 1.05), 'Q': (84, 0.88, -0.03, 1.0)}
mod = runpy.run_path(sys.argv[1]); mode = sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else None
FIX = mod.get('FIX', []); ACC = mod.get('ACC', {}); meta = {}
def kana(q):
    o = []
    for ap in q.accent_phrases:
        ms = ''.join(m.text for m in ap.moras); a = ap.accent
        o.append(ms[:a] + "'" + ms[a:] if a < len(ms) else ms + "'")
        if ap.pause_mora: o.append('、')
    return ' '.join(o)
for i, s, t in mod['L']:
    x = t
    for a, b in FIX: x = x.replace(a, b)
    sid, sp, pi, it = ST[s]
    q = syn.create_audio_query(x, sid)
    if i in ACC:
        for ap in q.accent_phrases:
            ms = ''.join(m.text for m in ap.moras)
            if ms in ACC[i]: ap.accent = ACC[i][ms]
        q.accent_phrases = syn.replace_mora_pitch(q.accent_phrases, sid)
    if mode == 'dump': print(i, kana(q)); continue
    q.speed_scale = sp; q.pitch_scale = pi; q.intonation_scale = it; q.pre_phoneme_length = .05; q.post_phoneme_length = .15
    w = syn.synthesis(q, sid); os.makedirs(out, exist_ok=True); open(f'{out}/{i}.wav', 'wb').write(w)
    with wave.open(io.BytesIO(w)) as wf: meta[i] = round(wf.getnframes() / wf.getframerate(), 2)
if out and mode != 'dump': json.dump(meta, open(f'{out}/durations.json', 'w'), indent=0); print('total', round(sum(meta.values()), 1))
