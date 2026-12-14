import requests, json, sys
S = requests.Session(); S.headers['User-Agent'] = 'maebashi-zukan-probe/1.0'
out = []
for u in ['https://api.plateau.reearth.io/datacatalog/plateau-datasets', 'https://api.plateau.reearth.io/datacatalog/plateau-datasets/10201']:
    try:
        r = S.get(u, timeout=120); out.append(f'{u} {r.status_code} {len(r.content)}')
        j = r.json()
        items = j.get('datasets', j) if isinstance(j, dict) else j
        if isinstance(items, dict): items = items.get('data', [])
        for it in items:
            s = json.dumps(it, ensure_ascii=False)
            if ('10201' in s or '前橋' in s) and ('bldg' in s or '建築物' in s):
                out.append(s[:1500])
    except Exception as e: out.append(f'{u} ERR {e}')
open('tools/probe.log', 'w').write('\n'.join(out))
print('\n'.join(out)[:5000])
