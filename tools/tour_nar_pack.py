import json, runpy, subprocess, wave, collections
mod = runpy.run_path('script_tour.py'); dur = json.load(open('nar/durations.json'))
DISP = [('千八百九十五年', '1895年'), ('千八百八十四年', '1884年'), ('三人目', '3人目'), ('三十二階', '32階'), ('第一回', '第1回'), ('七キロ', '7キロ'),
        ('およそ三十四分', 'およそ34分'), ('およそ十八分', 'およそ18分'), ('およそ十六分', 'およそ16分'), ('およそ十五分', 'およそ15分'), ('およそ十二分', 'およそ12分'),
        ('およそ十分', 'およそ10分'), ('およそ七分', 'およそ7分'), ('およそ四分', 'およそ4分'), ('およそ三分', 'およそ3分')]
def disp(t):
    for a, b in DISP: t = t.replace(a, b)
    return t
GAP = 0.55; groups = collections.OrderedDict()
for i, s, t in mod['L']:
    g = 'intro' if i[0] == 'i' else 'end' if i[0] == 'e' else 's' + i[1:3]
    groups.setdefault(g, []).append((i, t))
out = {}
for g, items in groups.items():
    lst = []; tt = 0.25; lines = []
    open('sil.txt', 'w')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', str(GAP), 'gap.wav'])
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.25', 'lead.wav'])
    files = ['lead.wav']
    for k, (i, t) in enumerate(items):
        d = dur[i]; lines.append({'t': disp(t), 's': round(tt, 2), 'e': round(tt + d, 2)}); tt += d; files.append(f'nar/{i}.wav')
        if k < len(items) - 1: files.append('gap.wav'); tt += GAP
    open('list.txt', 'w').write(''.join(f"file '{f}'\n" for f in files))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-af', 'loudnorm=I=-15:TP=-1.5:LRA=11', '-ar', '44100', '-ac', '1', '-b:a', '64k', f'/home/claude/mz-repo/tour/audio/{g}.mp3'], check=True)
    out[g] = {'src': f'audio/{g}.mp3?v=3', 'dur': round(tt, 2), 'lines': lines}
    print(g, round(tt, 1), 's', len(lines))
json.dump(out, open('/home/claude/mz-repo/tour/nar.json', 'w'), ensure_ascii=False, separators=(',', ':'))
