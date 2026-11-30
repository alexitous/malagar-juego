import json, sys, urllib.request, os
def get(u, p):
    if os.path.exists(p): return
    req = urllib.request.Request(u, headers={'User-Agent': 'malagar-juego/1.0'})
    open(p, 'wb').write(urllib.request.urlopen(req, timeout=60).read())
for name in sys.argv[2:]:
    req = urllib.request.Request('https://api.polyhaven.com/files/' + name, headers={'User-Agent': 'malagar-juego/1.0'})
    d = json.load(urllib.request.urlopen(req, timeout=60))
    maps = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'} if sys.argv[1] == 'all' else {'Diffuse': 'diff'}
    for k, s in maps.items():
        if k in d: get(d[k]['1k']['jpg']['url'], f'tex/{name}_{s}.jpg')
        else: print('falta', name, k, list(d.keys()))
    print('ok', name)
