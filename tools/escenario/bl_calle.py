"""Calle de poblado japonés tradicional: geometría por código + mapa de luz horneado (noche con farolillos).
Coordenadas de trabajo = las del juego (x a lo largo de la calle, y arriba, z hacia la cámara)."""
import bpy, bmesh, math, json, random, sys
import numpy as np
from mathutils import Vector
A = sys.argv[sys.argv.index('--') + 1:]
LM, SAMPLES = int(A[0]), int(A[1])
OUT = '/root/malagar-3d/calle/'
rnd = random.Random(7)
MATS = ['madera', 'madera2', 'madera3', 'yeso', 'yeso2', 'piedra', 'losa', 'tierra', 'teja', 'bambu', 'papel', 'rotulos', 'faroles', 'agua', 'rojo', 'oscuro']
TILE = dict(madera=1.6, madera2=1.5, madera3=1.8, yeso=2.6, yeso2=2.4, piedra=2.2, losa=2.6, tierra=4.0, teja=2.0, bambu=1.3, papel=0.9, rotulos=1, faroles=1, agua=3, rojo=1.6, oscuro=1)
CELLS = json.load(open(OUT + 'atlas.json'))
ALIAS = {}                      # estilo de la casa en curso: p. ej. {'madera': 'madera2', 'yeso': 'yeso2'}
TINT = [1.0, 1.0, 1.0]          # tinte por vértice de la casa en curso
COLS = []
V, F, UVS, FM, LMC = [], [], [], [], []   # LMC: (carta, coords 2D en metros) por cara para el mapa de luz
NCH = [0]
lamps, obstacles, blights = [], [], []
MZ = [None]     # si no es None, todo lo que se emite se refleja en z (casas del lado sur: z' = MZ - z)

def face(mat, pts, hint, uv=None, swap=False, lm=None):
    """Añade un polígono orientado según hint. Se descartan las caras que la cámara nunca ve desde la calle:
    las que tocan el suelo mirando abajo y las traseras de las casas (norte en el lado norte, sur en el lado sur)."""
    mat = ALIAS.get(mat, mat)
    pts = [Vector(p) for p in pts]; h = Vector(hint)
    if MZ[0] is not None:
        pts = [Vector((p.x, p.y, MZ[0] - p.z)) for p in pts]; h = Vector((h.x, h.y, -h.z))
    n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
    if n.dot(h) < 0: pts.reverse(); uv = uv[::-1] if uv else None; lm = (lm[0], lm[1][::-1]) if lm else None
    cz = sum(p.z for p in pts) / len(pts)
    if h.y < -0.9 and max(p.y for p in pts) < 0.06: return
    if (h.z < -0.9 and cz < -5.5) or (h.z > 0.9 and cz > 6.9): return
    if uv is None:
        s = TILE[mat]; a = max(range(3), key=lambda i: abs(h[i]))
        uv = [((p.z, p.y) if a == 0 else (p.x, p.z) if a == 1 else (p.x, p.y)) for p in pts]
        uv = [((v, u) if swap else (u, v)) for u, v in uv]; uv = [(u / s, v / s) for u, v in uv]
    b = len(V)
    V.extend((p.x, -p.z, p.y) for p in pts)          # juego -> Blender (Z arriba)
    F.append(list(range(b, b + len(pts)))); UVS.append(uv); FM.append(MATS.index(mat))
    # color por vértice: tinte de la casa y suciedad que sube desde el suelo en muros y madera
    grime = mat in ('yeso', 'yeso2', 'madera', 'madera2', 'madera3') and abs(h.y) < 0.5
    COLS.append([tuple(c * ((0.62 + 0.38 * min(1.0, q.y / 1.6)) if grime else 1.0) for c in TINT) for q in pts])
    if lm is None:                                   # carta propia: la cara proyectada en su plano
        nn = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized(); e = (pts[1] - pts[0]).normalized(); g = nn.cross(e)
        NCH[0] += 1; lm = (NCH[0], [((q - pts[0]).dot(e), (q - pts[0]).dot(g)) for q in pts])
    LMC.append(lm)

def box(mat, x0, x1, y0, y1, z0, z1, swap=False, skip=''):
    c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    for name, idx, h in (('+z', (4, 5, 6, 7), (0, 0, 1)), ('-z', (0, 1, 2, 3), (0, 0, -1)), ('+x', (1, 5, 6, 2), (1, 0, 0)), ('-x', (0, 4, 7, 3), (-1, 0, 0)), ('+y', (3, 2, 6, 7), (0, 1, 0)), ('-y', (0, 1, 5, 4), (0, -1, 0))):
        if name not in skip: face(mat, [c[i] for i in idx], h, swap=swap)

def cyl(mat, x, z, y0, y1, r0, r1=None, n=10, cap=True, fit=False, cell=None, v0=0.0, v1=1.0):
    r1 = r0 if r1 is None else r1
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        am = (a0 + a1) / 2
        p = [(x + math.cos(a0) * r0, y0, z + math.sin(a0) * r0), (x + math.cos(a1) * r0, y0, z + math.sin(a1) * r0), (x + math.cos(a1) * r1, y1, z + math.sin(a1) * r1), (x + math.cos(a0) * r1, y1, z + math.sin(a0) * r1)]
        s = TILE[mat]; c = 2 * math.pi * r0
        uv = [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)] if fit else [(c * i / n / s, y0 / s), (c * (i + 1) / n / s, y0 / s), (c * (i + 1) / n / s, y1 / s), (c * i / n / s, y1 / s)]
        if cell:
            cx0, cy0, cx1, cy1 = CELLS[cell]
            uv = [(cx0 + (cx1 - cx0) * (1 - u if MZ[0] is None else u), 1 - (cy1 - (cy1 - cy0) * (v0 + (v1 - v0) * v))) for u, v in [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)]]
        face(mat, p, (math.cos(am), 0.01, math.sin(am) + 0.2), uv=uv)
    if cap and r1 > 0.01: face(mat, [(x + math.cos(2 * math.pi * i / n) * r1, y1, z + math.sin(2 * math.pi * i / n) * r1) for i in range(n)], (0, 1, 0))

RIB = [(-0.08, 0.0), (-0.045, 0.04), (0.0, 0.058), (0.045, 0.04), (0.08, 0.0)]
def slope(xa, xb, zt, yt, zb, yb, sag=0.07, rows=3, mat='teja'):
    """Faldón de tejas kawara: lomos semicirculares que bajan del caballete al alero, con ligera curva."""
    L = math.hypot(zb - zt, yb - yt); nz = (yt - yb) / L; ny = abs(zb - zt) / L; sgn = 1 if zb > zt else -1
    hint = (0, ny, nz * sgn)
    xs = []; x = xa
    while x < xb - 0.01:
        for dx, h in RIB:
            if x + 0.08 + dx <= xb: xs.append((x + 0.08 + dx, h))
        x += 0.3
    xs = [(xa, 0.0)] + xs + [(xb, 0.0)]
    NCH[0] += 1; ch = NCH[0]
    def P(xh, t):
        x, h = xh; s = math.sin(math.pi * t) * sag
        return (x, yt + (yb - yt) * t - s * ny + h * ny, zt + (zb - zt) * t + h * hint[2] - s * hint[2])
    for r in range(rows - 1):
        t0, t1 = r / (rows - 1), (r + 1) / (rows - 1)
        for i in range(len(xs) - 1):
            p = [P(xs[i], t0), P(xs[i + 1], t0), P(xs[i + 1], t1), P(xs[i], t1)]
            s = TILE[mat]; uv = [(xs[i][0] / s, -t0 * L / s), (xs[i + 1][0] / s, -t0 * L / s), (xs[i + 1][0] / s, -t1 * L / s), (xs[i][0] / s, -t1 * L / s)]
            face(mat, p, hint, uv=uv, lm=(ch, [(xs[i][0], t0 * L), (xs[i + 1][0], t0 * L), (xs[i + 1][0], t1 * L), (xs[i][0], t1 * L)]))
    if mat == 'teja' and rows >= 2:
        x = xa
        while x < xb - 0.2:                                                # disco que cierra cada lomo en el alero
            c = P((x + 0.08, 0.02), 1.0)
            face('teja', [(c[0] + math.cos(k * math.pi / 3) * 0.075, c[1] + math.sin(k * math.pi / 3) * 0.075, c[2] + sgn * 0.004) for k in range(6)], (0, 0, sgn))
            x += 0.3

def lamp(x, y, z, kind='farol', power=22.0, col=(1.0, 0.55, 0.22)):
    if MZ[0] is not None: z = MZ[0] - z
    lamps.append(dict(x=round(x, 2), y=round(y, 2), z=round(z, 2), rojo=kind == 'farolrojo'))
    blights.append((x, y, z, power, col))

def aq(mat, cell, bl, br, tr, tl, hint, u0=0.0, u1=1.0, v0=0.0, v1=1.0, both=False):
    """Rectángulo con un recorte del atlas. Con el reflejo del lado sur se invierte u para que el texto no salga del revés."""
    cx0, cy0, cx1, cy1 = CELLS[cell]
    def U(u): return cx0 + (cx1 - cx0) * (u if MZ[0] is None else 1 - u)
    def Vv(v): return 1 - (cy1 - (cy1 - cy0) * v)
    face(mat, [bl, br, tr, tl], hint, uv=[(U(u0), Vv(v0)), (U(u1), Vv(v0)), (U(u1), Vv(v1)), (U(u0), Vv(v1))])
    if both:
        o = Vector(hint) * -0.012
        q = [tuple(Vector(p) + o) for p in (bl, br, tr, tl)]
        face(mat, q, tuple(-Vector(hint)), uv=[(U(u1), Vv(v0)), (U(u0), Vv(v0)), (U(u0), Vv(v1)), (U(u1), Vv(v1))])

PROF = [(-0.26, 0.09), (-0.21, 0.15), (-0.11, 0.195), (0.0, 0.21), (0.11, 0.195), (0.21, 0.15), (0.26, 0.09)]
NFAROL = [0]
def chochin(x, y, z, red=False, cell=None, s=1.0, light=110.0, rope=0.35):
    """Farolillo de papel: cuerpo abombado con aros, tapas negras, cordón y borla."""
    if cell is None:
        NFAROL[0] += 1; cell = (['farol2', 'farol3'] if red else ['farol0', 'farol1', 'farol4'])[NFAROL[0] % (2 if red else 3)]
    red = cell in ('farol2', 'farol3')
    pr = PROF if s > 0.8 else PROF[::2]
    for (ya, ra), (yb, rb) in zip(pr[:-1], pr[1:]):
        cyl('faroles', x, z, y + ya * s, y + yb * s, ra * s, rb * s, n=12 if s > 0.8 else 8, cap=False, fit=True, cell=cell, v0=(ya + 0.26) / 0.52, v1=(yb + 0.26) / 0.52)
    cyl('oscuro', x, z, y + 0.26 * s, y + 0.31 * s, 0.1 * s, n=8); cyl('oscuro', x, z, y - 0.31 * s, y - 0.26 * s, 0.1 * s, n=8, cap=False)
    if rope: box('oscuro', x - 0.008, x + 0.008, y + 0.31 * s, y + 0.31 * s + rope, z - 0.008, z + 0.008)
    if s > 0.8: box('rojo', x - 0.02, x + 0.02, y - 0.5 * s, y - 0.31 * s, z - 0.02, z + 0.02)
    if light: lamp(x, y - 0.1, z + 0.3, 'farolrojo' if red else 'farol', light, (1.0, 0.3, 0.12) if red else (1.0, 0.58, 0.25))

def andon(x, z):
    """Farola de calle: poste, caja de papel con retícula y tejadillo."""
    cyl('piedra', x, z, 0, 0.14, 0.2, 0.16, n=8)
    box('madera3', x - 0.055, x + 0.055, 0.14, 1.2, z - 0.055, z + 0.055)
    box('madera3', x - 0.2, x + 0.2, 1.2, 1.25, z - 0.2, z + 0.2)
    for nx, nz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        tx, tz = -nz, nx; cx, cz = x + nx * 0.165, z + nz * 0.165
        aq('faroles', 'andon', (cx - tx * 0.165, 1.25, cz - tz * 0.165), (cx + tx * 0.165, 1.25, cz + tz * 0.165), (cx + tx * 0.165, 1.72, cz + tz * 0.165), (cx - tx * 0.165, 1.72, cz - tz * 0.165), (nx, 0, nz))
    for sx in (-1, 1):
        for sz in (-1, 1): box('madera3', x + sx * 0.165 - 0.02, x + sx * 0.165 + 0.02, 1.2, 1.74, z + sz * 0.165 - 0.02, z + sz * 0.165 + 0.02)
    for (ya, ra), (yb, rb) in (((1.72, 0.34), (1.9, 0.1)), ((1.9, 0.1), (1.98, 0.03))):
        cyl('madera2', x, z, ya, yb, ra, rb, n=4, cap=False)
    box('madera2', x - 0.3, x + 0.3, 1.7, 1.74, z - 0.3, z + 0.3)
    obstacles.append(dict(x=x, z=z, r=0.3)); lamp(x, 1.45, z + 0.42, 'farol', 190.0)

def toro(x, z):
    """Linterna de piedra: base, fuste, plataforma, cámara de luz con ventanas y tejadillo con remate."""
    cyl('piedra', x, z, 0, 0.12, 0.36, 0.33, n=6); cyl('piedra', x, z, 0.12, 0.26, 0.26, 0.2, n=6)
    cyl('piedra', x, z, 0.26, 0.92, 0.13, 0.11, n=8); cyl('piedra', x, z, 0.92, 0.98, 0.14, 0.26, n=6); cyl('piedra', x, z, 0.98, 1.06, 0.3, n=6)
    for nx, nz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        tx, tz = -nz, nx; cx, cz = x + nx * 0.14, z + nz * 0.14
        aq('faroles', 'brasa', (cx - tx * 0.09, 1.1, cz - tz * 0.09), (cx + tx * 0.09, 1.1, cz + tz * 0.09), (cx + tx * 0.09, 1.31, cz + tz * 0.09), (cx - tx * 0.09, 1.31, cz - tz * 0.09), (nx, 0, nz))
    for sx in (-1, 1):
        for sz in (-1, 1): box('piedra', x + sx * 0.14 - 0.05, x + sx * 0.14 + 0.05, 1.06, 1.35, z + sz * 0.14 - 0.05, z + sz * 0.14 + 0.05)
    for sx in (-1, 1): box('piedra', x + sx * 0.165 - 0.025, x + sx * 0.165 + 0.025, 1.06, 1.1, z - 0.1, z + 0.1); box('piedra', x - 0.1, x + 0.1, 1.06, 1.1, z + sx * 0.165 - 0.025, z + sx * 0.165 + 0.025)
    cyl('piedra', x, z, 1.35, 1.4, 0.42, 0.44, n=6); cyl('piedra', x, z, 1.4, 1.62, 0.44, 0.1, n=6); cyl('piedra', x, z, 1.62, 1.7, 0.07, 0.1, n=6); cyl('piedra', x, z, 1.7, 1.82, 0.1, 0.02, n=6)
    obstacles.append(dict(x=x, z=z, r=0.4)); lamp(x, 1.2, z - 0.36, 'farol', 90.0)

def nobori(x, z, k):
    """Estandarte vertical en su caña de bambú; mira a lo largo de la calle."""
    cyl('bambu', x, z, 0, 3.9, 0.028, 0.022, n=6); cyl('piedra', x, z, 0, 0.16, 0.16, 0.13, n=6)
    box('bambu', x - 0.015, x + 0.015, 3.66, 3.69, z, z + 0.62)
    aq('rotulos', f'nobori{k % 4}', (x, 0.95, z + 0.6), (x, 0.95, z + 0.06), (x, 3.66, z + 0.06), (x, 3.66, z + 0.6), (1, 0, 0), both=True)
    obstacles.append(dict(x=x, z=z, r=0.16))

def guirnalda(x, k):
    """Cuerda de farolillos de fiesta que cruza la calle entre dos cañas altas."""
    za, zb, top = -4.55, 4.75, 5.3
    for zz in (za, zb):
        cyl('bambu', x, zz, 0, top + 0.15, 0.045, 0.035, n=6)
    N = 9; pts = []
    for i in range(N * 2 + 1):
        t = i / (N * 2); pts.append((za + (zb - za) * t, top - 0.95 * math.sin(math.pi * t)))
    for (z0, y0), (z1, y1) in zip(pts[:-1], pts[1:]):
        face('oscuro', [(x - 0.012, y0, z0), (x + 0.012, y0, z0), (x + 0.012, y1, z1), (x - 0.012, y1, z1)], (0, 1, 0)); face('oscuro', [(x, y0 - 0.012, z0), (x, y0 + 0.012, z0), (x, y1 + 0.012, z1), (x, y1 - 0.012, z1)], (1, 0, 0))
    for i in range(1, N * 2, 2):
        zz, yy = pts[i]
        chochin(x, yy - 0.3, zz, cell=['fiesta', 'farol1', 'fiesta', 'farol2'][(i // 2 + k) % 4], s=0.62, light=42.0 if (i // 2) % 2 == 0 else 0, rope=0.12)

def banco(x, z):
    """Banco de casa de té con paño rojo y sombrilla de papel."""
    box('madera3', x - 0.8, x + 0.8, 0.38, 0.44, z - 0.3, z + 0.3); box('rojo', x - 0.82, x + 0.82, 0.44, 0.46, z - 0.32, z + 0.32)
    for sx in (-0.7, 0.7):
        for sz in (-0.24, 0.24): box('madera3', x + sx - 0.03, x + sx + 0.03, 0, 0.38, z + sz - 0.03, z + sz + 0.03)
    px, pz = x + 1.05, z - 0.1
    cyl('bambu', px, pz, 0, 2.5, 0.03, n=6)
    n = 16
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        face('rojo', [(px, 2.52, pz), (px + math.cos(a0) * 1.25, 2.1, pz + math.sin(a0) * 1.25), (px + math.cos(a1) * 1.25, 2.1, pz + math.sin(a1) * 1.25)], (math.cos((a0 + a1) / 2) * 0.3, 1, math.sin((a0 + a1) / 2) * 0.3))
        face('madera3', [(px, 2.5, pz), (px + math.cos(a0) * 1.25, 2.08, pz + math.sin(a0) * 1.25), (px + math.cos(a1) * 1.25, 2.08, pz + math.sin(a1) * 1.25)], (0, -1, 0))
    obstacles.append(dict(x=x, z=z, r=0.85)); obstacles.append(dict(x=px, z=pz, r=0.15))

def cubos(x, z):
    """Tonel de agua contra incendios con su pirámide de cubos y tejadillo."""
    cyl('madera3', x, z, 0, 0.9, 0.42, 0.46, n=10)
    for y in (0.15, 0.75): cyl('bambu', x, z, y - 0.03, y + 0.03, 0.47, n=10, cap=False)
    for dx, dy in ((-0.2, 0.9), (0.2, 0.9), (0, 1.16)): cyl('madera', x + dx, z, dy, dy + 0.26, 0.15, 0.17, n=8)
    box('madera2', x - 0.6, x + 0.6, 1.6, 1.64, z - 0.5, z + 0.5)
    for sx in (-0.5, 0.5): box('madera3', x + sx - 0.03, x + sx + 0.03, 0, 1.6, z - 0.4, z - 0.34)
    obstacles.append(dict(x=x, z=z, r=0.6))

def trastos(x, z, k):
    """Cajas, sacos y tinajas apilados delante de una tienda."""
    if k % 3 == 0:
        box('madera', x - 0.35, x + 0.35, 0, 0.5, z - 0.3, z + 0.3); box('madera3', x - 0.25, x + 0.3, 0.5, 0.9, z - 0.25, z + 0.2); box('madera', x + 0.45, x + 0.95, 0, 0.42, z - 0.2, z + 0.3)
    elif k % 3 == 1:
        for dx, r, hh in ((0, 0.26, 0.62), (0.55, 0.2, 0.48), (0.28, 0.16, 0.38)):
            zz = z + (0.35 if r < 0.2 else 0)
            cyl('oscuro' if r > 0.22 else 'rojo', x + dx, zz, 0, hh * 0.6, r * 0.7, r, n=10, cap=False); cyl('oscuro' if r > 0.22 else 'rojo', x + dx, zz, hh * 0.6, hh, r, r * 0.55, n=10)
    else:
        for i, (dx, dy) in enumerate(((0, 0), (0.62, 0), (0.31, 0.36))):
            for j in range(8):
                a0, a1 = 2 * math.pi * j / 8, 2 * math.pi * (j + 1) / 8
                face('bambu', [(x + dx - 0.3, dy + 0.2 + math.cos(a0) * 0.2, z + math.sin(a0) * 0.2), (x + dx + 0.3, dy + 0.2 + math.cos(a0) * 0.2, z + math.sin(a0) * 0.2), (x + dx + 0.3, dy + 0.2 + math.cos(a1) * 0.2, z + math.sin(a1) * 0.2), (x + dx - 0.3, dy + 0.2 + math.cos(a1) * 0.2, z + math.sin(a1) * 0.2)], (0, math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2)))
            for sx in (-0.3, 0.3): face('bambu', [(x + dx + sx, dy + 0.2 + math.cos(2 * math.pi * j / 8) * 0.2, z + math.sin(2 * math.pi * j / 8) * 0.2) for j in range(8)], (sx, 0, 0))
    obstacles.append(dict(x=x + 0.3, z=z, r=0.6))

def barrel(x, z, h=0.78):
    cyl('madera3', x, z, 0, h * 0.5, 0.3, 0.35, n=10, cap=False); cyl('madera3', x, z, h * 0.5, h, 0.35, 0.3, n=10)
    for y in (0.14, h - 0.14): cyl('bambu', x, z, y - 0.03, y + 0.03, 0.35, n=10, cap=False)

STYLES = [({}, (1.0, 1.0, 1.0)), ({'madera': 'madera2'}, (1.0, 1.0, 1.0)), ({'madera': 'madera3', 'yeso': 'yeso2'}, (1.0, 0.97, 0.93)), ({'yeso': 'yeso2'}, (0.9, 0.88, 0.84)),
          ({'madera': 'madera2', 'yeso': 'yeso2'}, (1.0, 1.0, 1.0)), ({'madera': 'madera3'}, (1.06, 1.0, 0.94)), ({}, (0.82, 0.8, 0.78))]
def house(x0, w, d, zf, storeys, bays, idx=0):
    al, tn = STYLES[idx % len(STYLES)]
    ALIAS.clear(); ALIAS.update(al); TINT[:] = tn
    house_body(x0, w, d, zf, storeys, bays, idx)
    ALIAS.clear(); TINT[:] = (1.0, 1.0, 1.0)

def house_body(x0, w, d, zf, storeys, bays, idx):
    x1, zb = x0 + w, zf - d
    y0, y1 = 0.35, 2.95
    yt = y1 + (1.95 if storeys == 2 else 0.55)
    box('piedra', x0 - 0.1, x1 + 0.1, 0, y0, zb, zf + 0.35)
    box('yeso', x0, x1, y0, yt, zb, zf - 0.12)
    for sx in (x0 - 0.035, x1):                                           # zócalo de tablas en los laterales
        box('madera', sx, sx + 0.035, y0, y0 + 1.25, zb, zf - 0.1)
        for zz in (zb + 0.1, (zb + zf) / 2, zf - 0.2): box('madera', sx - 0.02, sx + 0.055, y0, yt, zz - 0.07, zz + 0.07)
    nb = len(bays); bw = w / nb
    for i in range(nb + 1): box('madera', x0 + i * bw - 0.08, x0 + i * bw + 0.08, y0, yt, zf - 0.12, zf + 0.06)
    for ya, yb in ((y0, y0 + 0.14), (y1 - 0.2, y1), (yt - 0.16, yt)): box('madera', x0, x1, ya, yb, zf - 0.12, zf + 0.08, swap=True)
    ya, yb = y0 + 0.14, y1 - 0.2
    for i, kind in enumerate(bays):
        bx0, bx1 = x0 + i * bw + 0.08, x0 + (i + 1) * bw - 0.08; cx = (bx0 + bx1) / 2
        if kind == 'celosia':
            face('papel', [(bx0, ya + 0.5, zf - 0.07), (bx1, ya + 0.5, zf - 0.07), (bx1, yb, zf - 0.07), (bx0, yb, zf - 0.07)], (0, 0, 1))
            box('madera', bx0, bx1, ya, ya + 0.5, zf - 0.1, zf - 0.03)
            x = bx0 + 0.04
            while x < bx1 - 0.03: box('madera', x, x + 0.035, ya + 0.5, yb, zf - 0.035, zf, skip='+y'); x += 0.115
            for yy in (ya + 0.5, ya + 1.25, yb - 0.05): box('madera', bx0, bx1, yy, yy + 0.05, zf - 0.04, zf + 0.012, swap=True)
        elif kind == 'yeso':
            box('madera', bx0, bx1, ya, ya + 0.95, zf - 0.1, zf - 0.03)
            box('madera', bx0, bx1, ya + 0.95, ya + 1.03, zf - 0.1, zf + 0.01, swap=True)
            face('yeso', [(bx0, ya + 1.03, zf - 0.06), (bx1, ya + 1.03, zf - 0.06), (bx1, yb, zf - 0.06), (bx0, yb, zf - 0.06)], (0, 0, 1))
            if (i + idx) % 2 == 0:                                          # inuyarai: faldón curvo de bambú que protege el muro
                prof = [(0.5, 0.0), (0.36, 0.42), (0.17, 0.74), (0.02, 0.9)]
                for (za_, ya_), (zb_, yb_) in zip(prof[:-1], prof[1:]):
                    face('bambu', [(bx0, y0 + ya_, zf + za_), (bx1, y0 + ya_, zf + za_), (bx1, y0 + yb_, zf + zb_), (bx0, y0 + yb_, zf + zb_)], (0, 0.5, 1))
                for yy_, zz_ in ((0.42, 0.37), (0.74, 0.18)): box('madera2', bx0, bx1, y0 + yy_ - 0.015, y0 + yy_ + 0.015, zf + zz_, zf + zz_ + 0.02, swap=True)
        elif kind == 'puerta':
            face('oscuro', [(bx0, y0, zf - 0.5), (bx1, y0, zf - 0.5), (bx1, yb, zf - 0.5), (bx0, yb, zf - 0.5)], (0, 0, 1))
            face('piedra', [(bx0, y0 + 0.01, zf - 0.5), (bx1, y0 + 0.01, zf - 0.5), (bx1, y0 + 0.01, zf), (bx0, y0 + 0.01, zf)], (0, 1, 0))
            px0, px1 = (bx0, cx + 0.1) if i % 2 else (cx - 0.1, bx1)       # hoja shōji a medio abrir
            face('papel', [(px0, ya + 0.35, zf - 0.14), (px1, ya + 0.35, zf - 0.14), (px1, yb, zf - 0.14), (px0, yb, zf - 0.14)], (0, 0, 1))
            box('madera', px0, px1, ya, ya + 0.35, zf - 0.17, zf - 0.12)
            for xx in (px0, px1 - 0.05): box('madera', xx, xx + 0.05, ya, yb, zf - 0.17, zf - 0.11)
            n3 = 3; nw = (bx1 - bx0) / n3                                  # cortina noren
            for k in range(n3): aq('rotulos', f'noren{(idx + i) % 4}', (bx0 + k * nw + 0.02, yb - 0.85, zf + 0.03), (bx0 + (k + 1) * nw - 0.02, yb - 0.85, zf + 0.03), (bx0 + (k + 1) * nw - 0.02, yb, zf + 0.03), (bx0 + k * nw + 0.02, yb, zf + 0.03), (0, 0, 1), u0=k / n3, u1=(k + 1) / n3)
            # rótulo colgante perpendicular a la fachada
            kx = bx1 + 0.06
            aq('rotulos', f'kanban{(idx * 2 + i) % 6}', (kx, 1.72, zf + 1.08), (kx, 1.72, zf + 0.72), (kx, 2.78, zf + 0.72), (kx, 2.78, zf + 1.08), (1, 0, 0), both=True)
            box('madera2', kx - 0.02, kx + 0.008, 2.78, 2.83, zf + 0.6, zf + 1.12)
            box('madera', bx0 - 0.05, bx1 + 0.05, yb - 0.02, yb + 0.03, zf + 0.02, zf + 0.06, swap=True)
            chochin(bx0 - 0.08, 2.05, zf + 0.85, red=(i + int(x0)) % 2 == 0)
        elif kind == 'tienda':
            zi = zf - 1.5
            face('papel', [(bx0, ya + 0.45, zi), (bx1, ya + 0.45, zi), (bx1, yb, zi), (bx0, yb, zi)], (0, 0, 1))
            box('madera', bx0, bx1, y0, ya + 0.45, zi, zf - 0.05)
            for xx, hx in ((bx0, 1), (bx1, -1)): face('madera', [(xx, ya + 0.45, zi), (xx, ya + 0.45, zf), (xx, yb, zf), (xx, yb, zi)], (hx, 0, 0))
            for k in range(3): barrel_small = box('madera', bx0 + 0.3 + k * 0.6, bx0 + 0.7 + k * 0.6, ya + 0.45, ya + 0.75 + 0.1 * (k % 2), zi + 0.3, zi + 0.7)
            n4 = 4; nw = (bx1 - bx0) / n4
            for k in range(n4): aq('rotulos', f'noren{(idx + i + 1) % 4}', (bx0 + k * nw + 0.02, yb - 0.5, zf + 0.03), (bx0 + (k + 1) * nw - 0.02, yb - 0.5, zf + 0.03), (bx0 + (k + 1) * nw - 0.02, yb, zf + 0.03), (bx0 + k * nw + 0.02, yb, zf + 0.03), (0, 0, 1), u0=k / n4, u1=(k + 1) / n4, v0=0.45)
            if i == 0 or bays[i - 1] != 'tienda':                          # rótulo de la tienda de pie sobre el alero
                aq('rotulos', f'rotulo{idx % 2}', (cx - 0.75, y1 + 0.3, zf + 0.72), (cx + 0.75, y1 + 0.3, zf + 0.72), (cx + 0.75, y1 + 0.92, zf + 0.72), (cx - 0.75, y1 + 0.92, zf + 0.72), (0, 0, 1))
                for sx_ in (-0.6, 0.6): box('madera2', cx + sx_ - 0.03, cx + sx_ + 0.03, y1 + 0.2, y1 + 0.9, zf + 0.66, zf + 0.71)
            chochin(bx1 + 0.08, 2.05, zf + 0.85, red=True)
            blights.append((cx, 1.9, (zf - 0.6) if MZ[0] is None else MZ[0] - (zf - 0.6), 90.0, (1.0, 0.6, 0.3)))
    # alero de la planta baja (hisashi)
    slope(x0 - 0.2, x1 + 0.2, zf - 0.1, y1 + 0.5, zf + 1.2, y1 + 0.05, sag=0.03, rows=2)
    box('madera', x0 - 0.2, x1 + 0.2, y1 - 0.06, y1 + 0.05, zf + 1.14, zf + 1.2, swap=True)
    face('madera', [(x0 - 0.2, y1 + 0.46, zf - 0.1), (x1 + 0.2, y1 + 0.46, zf - 0.1), (x1 + 0.2, y1 + 0.01, zf + 1.2), (x0 - 0.2, y1 + 0.01, zf + 1.2)], (0, -1, 0.2))
    for i in range(nb + 1): box('madera', x0 + i * bw - 0.05, x0 + i * bw + 0.05, y1 - 0.12, y1 - 0.02, zf, zf + 1.15)
    for sx in (x0 - 0.2, x1 + 0.17): box('madera', sx, sx + 0.03, y1 - 0.02, y1 + 0.52, zf - 0.1, zf + 1.2)
    if storeys == 2:                                                       # ventanas mushiko de la planta alta
        for i in range(nb):
            if (i + nb) % 2 and nb > 2: continue
            bx0, bx1 = x0 + i * bw + 0.45, x0 + (i + 1) * bw - 0.45
            face('papel', [(bx0, y1 + 0.85, zf - 0.11), (bx1, y1 + 0.85, zf - 0.11), (bx1, yt - 0.4, zf - 0.11), (bx0, yt - 0.4, zf - 0.11)], (0, 0, 1))
            x = bx0
            while x < bx1 - 0.05: box('yeso', x, x + 0.09, y1 + 0.85, yt - 0.4, zf - 0.12, zf - 0.05, skip='+y'); x += 0.19
            box('madera', bx0 - 0.05, bx1 + 0.05, y1 + 0.79, y1 + 0.85, zf - 0.12, zf - 0.03, swap=True)
            if (i + idx) % 3 == 0:                                          # persiana de bambú a medio bajar
                aq('rotulos', 'sudare', (bx0 - 0.03, y1 + 1.2 + 0.1 * (idx % 3), zf - 0.02), (bx1 + 0.03, y1 + 1.2 + 0.1 * (idx % 3), zf - 0.02), (bx1 + 0.03, yt - 0.34, zf - 0.02), (bx0 - 0.03, yt - 0.34, zf - 0.02), (0, 0, 1))
    # tejado principal a dos aguas, caballete paralelo a la calle
    tan = math.tan(0.44); zr = (zf + zb) / 2; yr = yt + (d / 2) * tan + 0.05; ov = 0.8
    slope(x0 - 0.35, x1 + 0.35, zr, yr, zf + ov, yt - ov * tan + 0.05)
    slope(x0 - 0.35, x1 + 0.35, zr, yr, zb - ov, yt - ov * tan + 0.05)
    box('madera', x0 - 0.35, x1 + 0.35, yt - ov * tan - 0.1, yt - ov * tan + 0.04, zf + ov - 0.06, zf + ov, swap=True)
    face('madera', [(x0 - 0.35, yt + 0.0, zf - 0.12), (x1 + 0.35, yt + 0.0, zf - 0.12), (x1 + 0.35, yt - ov * tan + 0.0, zf + ov), (x0 - 0.35, yt - ov * tan + 0.0, zf + ov)], (0, -1, 0.2))
    for xx, hx in ((x0, -1), (x1, 1)):
        face('yeso', [(xx, yt, zb), (xx, yt, zf - 0.12), (xx, yr - 0.05, zr)], (hx, 0, 0))
        for za, zc in ((zr, zf + ov), (zr, zb - ov)):                       # tabla de borde del hastial
            ye = yt - ov * tan + 0.05; o = hx * 0.35
            face('madera', [(xx + o, yr - 0.02, za), (xx + o, ye - 0.02, zc), (xx + o, ye - 0.2, zc), (xx + o, yr - 0.2, za)], (hx, 0, 0), swap=True)
    box('teja', x0 - 0.42, x1 + 0.42, yr - 0.04, yr + 0.2, zr - 0.16, zr + 0.16)
    box('teja', x0 - 0.42, x1 + 0.42, yr + 0.2, yr + 0.3, zr - 0.09, zr + 0.09)
    for xx in (x0 - 0.42, x1 + 0.2): box('teja', xx, xx + 0.22, yr - 0.1, yr + 0.42, zr - 0.22, zr + 0.22)
    if w > 8.5 and storeys == 1:                                           # salida de humos sobre el caballete
        cx = (x0 + x1) / 2
        box('madera', cx - 0.7, cx + 0.7, yr + 0.2, yr + 0.6, zr - 0.4, zr + 0.4)
        slope(cx - 0.9, cx + 0.9, zr, yr + 0.95, zr + 0.7, yr + 0.6, sag=0.0, rows=2); slope(cx - 0.9, cx + 0.9, zr, yr + 0.95, zr - 0.7, yr + 0.6, sag=0.0, rows=2)

def back_house_unused(x0, w, d, zs, tall):
    """Casas del lado sur: se ven de espaldas, sobre todo el tejado."""
    x1, zb = x0 + w, zs + d; yt = 3.4 + (1.6 if tall else 0)
    box('piedra', x0 - 0.1, x1 + 0.1, 0, 0.35, zs, zb + 0.1)
    box('yeso', x0, x1, 0.35, yt, zs, zb)
    box('madera', x0 - 0.03, x1 + 0.03, 0.35, 1.6, zs - 0.03, zb + 0.035)
    for i in range(int(w / 1.8) + 1): box('madera', x0 + i * (w / int(w / 1.8)) - 0.07, x0 + i * (w / int(w / 1.8)) + 0.07, 0.35, yt, zb, zb + 0.06)
    tan = math.tan(0.44); zr = (zs + zb) / 2; yr = yt + (d / 2) * tan + 0.05; ov = 0.8
    slope(x0 - 0.35, x1 + 0.35, zr, yr, zb + ov, yt - ov * tan + 0.05); slope(x0 - 0.35, x1 + 0.35, zr, yr, zs - ov, yt - ov * tan + 0.05)
    box('madera', x0 - 0.35, x1 + 0.35, yt - ov * tan - 0.1, yt - ov * tan + 0.04, zb + ov - 0.06, zb + ov, swap=True)
    for xx, hx in ((x0, -1), (x1, 1)): face('yeso', [(xx, yt, zs), (xx, yt, zb), (xx, yr - 0.05, zr)], (hx, 0, 0))
    box('teja', x0 - 0.42, x1 + 0.42, yr - 0.04, yr + 0.2, zr - 0.16, zr + 0.16); box('teja', x0 - 0.42, x1 + 0.42, yr + 0.2, yr + 0.3, zr - 0.09, zr + 0.09)
    for xx in (x0 - 0.42, x1 + 0.2): box('teja', xx, xx + 0.22, yr - 0.1, yr + 0.42, zr - 0.22, zr + 0.22)

def torii(x):
    for z in (-3.9, 3.9):
        cyl('rojo', x, z, 0.3, 5.0, 0.27, 0.23, n=12); cyl('piedra', x, z, 0, 0.3, 0.42, 0.36, n=12)
        obstacles.append(dict(x=x, z=z, r=0.45))
    box('rojo', x - 0.14, x + 0.14, 3.85, 4.1, -4.5, 4.5, swap=True)
    box('rojo', x - 0.18, x + 0.18, 4.85, 5.12, -5.2, 5.2, swap=True)
    box('oscuro', x - 0.24, x + 0.24, 5.12, 5.24, -5.45, 5.45)
    box('rojo', x - 0.12, x + 0.12, 4.15, 4.85, -0.25, 0.25)

# ---------------- trazado ----------------
XL, XP, ZN, ZS = 46.0, 30.0, -5.6, 7.4
face('tierra', [(-XL - 4, 0, -7.4), (XL + 4, 0, -7.4), (XL + 4, 0, 5.2), (-XL - 4, 0, 5.2)], (0, 1, 0))
face('tierra', [(-XL - 4, 0, 6.4), (XL + 4, 0, 6.4), (XL + 4, 0, 8.1), (-XL - 4, 0, 8.1)], (0, 1, 0))
face('losa', [(-XL - 4, 0.012, -2.3), (XL + 4, 0.012, -2.3), (XL + 4, 0.012, 2.3), (-XL - 4, 0.012, 2.3)], (0, 1, 0))
box('piedra', -XL - 4, XL + 4, 0, 0.05, -4.75, -4.45, swap=True)
for z in (-2.45, 2.3): box('piedra', -XL - 4, XL + 4, 0, 0.03, z, z + 0.15, swap=True)
# canal con pretil y valla
face('agua', [(-XL - 4, -0.32, 5.2), (XL + 4, -0.32, 5.2), (XL + 4, -0.32, 6.4), (-XL - 4, -0.32, 6.4)], (0, 1, 0))
face('piedra', [(-XL - 4, -0.32, 5.2), (XL + 4, -0.32, 5.2), (XL + 4, 0.1, 5.2), (-XL - 4, 0.1, 5.2)], (0, 0, 1))
box('piedra', -XL - 4, XL + 4, 0, 0.1, 4.92, 5.2, swap=True); box('piedra', -XL - 4, XL + 4, 0, 0.1, 6.4, 6.68, swap=True)
bridges = [-21.0, 3.0, 24.0]
x = -XL
while x <= XL:
    if all(abs(x - b) > 1.6 for b in bridges):
        box('madera', x - 0.06, x + 0.06, 0.1, 1.0, 5.0, 5.12)
    x += 2.0
x = -XL
while x < XL:
    if all(abs(x + 1 - b) > 2.2 for b in bridges):
        for yy in (0.5, 0.88): box('madera', x, x + 2.0, yy, yy + 0.07, 5.03, 5.09, swap=True)
    x += 2.0
for b in bridges: box('madera', b - 1.2, b + 1.2, 0.04, 0.14, 4.8, 6.8)
# casas del lado norte
PAT1 = [['celosia', 'puerta', 'celosia', 'yeso'], ['tienda', 'tienda', 'puerta', 'yeso'], ['yeso', 'celosia', 'puerta', 'celosia', 'celosia'], ['celosia', 'celosia', 'puerta'], ['puerta', 'tienda', 'tienda', 'celosia', 'yeso'], ['yeso', 'puerta', 'celosia', 'celosia']]
x = -XL; i = 0; edges = []
while x < XL - 5:
    bays = PAT1[i % len(PAT1)]; w = len(bays) * rnd.choice([1.9, 2.0, 2.15]); d = rnd.choice([8.0, 9.0, 9.6])
    house(x, w, d, ZN + rnd.choice([0, 0, -0.25]), 2 if i % 3 != 1 else 1, bays, i)
    edges.append(x + w + 0.15); x += w + 0.3; i += 1
# casas del lado sur: las mismas casas, reflejadas para que la fachada mire a la calle
PAT2 = [['yeso', 'celosia', 'puerta', 'celosia'], ['celosia', 'puerta', 'yeso'], ['tienda', 'puerta', 'celosia', 'yeso', 'celosia'], ['puerta', 'celosia', 'celosia', 'yeso'], ['celosia', 'yeso', 'puerta', 'tienda', 'tienda']]
x = -XL + 1.2; i = 0; MZ[0] = 0.0
while x < XL - 5:
    bays = PAT2[i % len(PAT2)]; w = len(bays) * rnd.choice([1.9, 2.0, 2.15]); d = rnd.choice([7.5, 8.5])
    house(x, w, d, -(ZS + rnd.choice([0, 0.3])), 2 if i % 3 != 2 else 1, bays, i + 3)
    x += w + 0.3; i += 1
MZ[0] = None
# cierres en los dos extremos: muro con tejadillo y portón
for xe, hx in ((-XL - 0.5, 1), (XL + 0.5, -1)):
    box('yeso', xe - 0.4, xe + 0.4, 0.5, 4.6, -9, 10); box('piedra', xe - 0.5, xe + 0.5, 0, 0.5, -9, 10)
    box('madera', xe - 0.48, xe + 0.48, 0.5, 4.2, -2.4, 2.4); box('oscuro', xe - 0.52, xe + 0.52, 0.5, 3.9, -2.0, 2.0)
    for zz in (-2.4, 2.4): box('madera', xe - 0.55, xe + 0.55, 0, 4.9, zz - 0.2, zz + 0.2)
    box('teja', xe - 0.9, xe + 0.9, 4.6, 4.85, -9.2, 10.2); box('teja', xe - 0.45, xe + 0.45, 4.85, 5.1, -9.2, 10.2)
# farolas, linternas, barriles, torii
for k, e in enumerate(edges):
    if abs(e) < XP + 8 and k % 2 == 0: andon(round(e, 2), -4.05)
for xx in (-36, -27, -15, -9, 9, 15, 30, 37): toro(float(xx), 4.5)
for bx, bz in ((-12.5, -4.3), (-11.8, -4.35), (-12.1, -3.75), (7.2, -4.3), (20.4, -4.25), (21.1, -4.3), (-24.2, -4.3)):
    barrel(bx, bz); obstacles.append(dict(x=bx, z=bz, r=0.38))
torii(-XP - 1.5); torii(XP + 1.5)
for k, xx in enumerate((-27.0, -18.0, -9.0, 0.0, 9.0, 18.0, 27.0)): guirnalda(xx, k)
for k, (xx, zz) in enumerate(((-22.5, -4.15), (-5.0, -4.15), (6.0, 4.45), (14.0, -4.15), (-13.5, 4.45), (22.5, 4.45), (-33.0, 4.45), (34.0, -4.15))): nobori(xx, zz, k)
banco(-16.6, -3.75); banco(11.6, -3.8)
cubos(-30.4, -4.2); cubos(25.4, -4.2)
for k, (xx, zz) in enumerate(((-6.6, -4.3), (16.6, -4.3), (-20.6, -4.3), (3.6, 4.35), (-26.0, 4.35), (28.5, -4.3))): trastos(xx, zz, k)
json.dump(dict(bounds=dict(x=XP, z=4.3), obstacles=[dict(x=round(o['x'], 2), z=round(o['z'], 2), r=o['r']) for o in obstacles], lamps=lamps), open(OUT + 'calle.json', 'w'))

# ---------------- malla ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
me = bpy.data.meshes.new('Calle'); me.from_pydata(V, [], F)
uv = me.uv_layers.new(name='UVMap'); k = 0
col = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
for f, u, c in zip(F, UVS, COLS):
    for j in range(len(f)): uv.data[k].uv = u[j]; col.data[k].color = (*c[j], 1.0); k += 1
# --- mapa de luz: una carta rectangular por cara (o por faldón), empaquetadas en estantes ---
ch = {}
for fi, (c, co) in enumerate(LMC):
    r = ch.setdefault(c, [1e9, 1e9, -1e9, -1e9])
    for u, v in co: r[0] = min(r[0], u); r[1] = min(r[1], v); r[2] = max(r[2], u); r[3] = max(r[3], v)
def pack(D):
    items = sorted(((max(1, math.ceil((r[3] - r[1]) * D)) + 2, max(1, math.ceil((r[2] - r[0]) * D)) + 2, c) for c, r in ch.items()), reverse=True)
    pos = {}; x = y = rowh = 0
    for h, w_, c in items:
        if w_ > LM: return None
        if x + w_ > LM: x = 0; y += rowh; rowh = 0
        pos[c] = (x, y, w_, h); x += w_; rowh = max(rowh, h)
    return pos if y + rowh <= LM else None
lo, hi = 1.0, 80.0
for _ in range(18):
    mid = (lo + hi) / 2
    if pack(mid): lo = mid
    else: hi = mid
pos = pack(lo); print('RESULT cartas', len(ch), 'densidad px/m', round(lo, 1))
lml = me.uv_layers.new(name='LM'); k = 0
for c, co in LMC:
    r = ch[c]; px, py, pw, ph = pos[c]
    for u, v in co:
        fu = (u - r[0]) / max(1e-6, r[2] - r[0]); fv = (v - r[1]) / max(1e-6, r[3] - r[1])
        lml.data[k].uv = ((px + 1.5 + fu * (pw - 3)) / LM, (py + 1.5 + fv * (ph - 3)) / LM); k += 1
BAKE = dict(madera=(0.11, 0.075, 0.05), madera2=(0.035, 0.035, 0.04), madera3=(0.09, 0.06, 0.045), yeso=(0.62, 0.6, 0.54), yeso2=(0.42, 0.31, 0.19), piedra=(0.3, 0.3, 0.3), losa=(0.36, 0.36, 0.36),
            tierra=(0.22, 0.16, 0.11), teja=(0.1, 0.1, 0.11), bambu=(0.36, 0.27, 0.15), papel=(1, 0.62, 0.3, 5.0), rotulos=(0.18, 0.14, 0.12), faroles=(1, 0.5, 0.2, 4.5),
            agua=(0.02, 0.03, 0.04), rojo=(0.45, 0.07, 0.04), oscuro=(0.02, 0.02, 0.02))
img = bpy.data.images.new('LM', LM, LM, alpha=False, float_buffer=True)
for n in MATS:
    m = bpy.data.materials.new(n); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; c = BAKE[n]
    b.inputs['Base Color'].default_value = (*c[:3], 1); b.inputs['Roughness'].default_value = 0.9
    if len(c) == 4: b.inputs['Emission Color'].default_value = (*c[:3], 1); b.inputs['Emission Strength'].default_value = c[3]
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t
    me.materials.append(m)
for p, mi in zip(me.polygons, FM): p.material_index = mi
ob = bpy.data.objects.new('Calle', me); bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
for p in me.polygons: p.use_smooth = True
me.set_sharp_from_angle(angle=math.radians(40))
me.uv_layers.active = me.uv_layers['LM']
print('RESULT tris', sum(len(p.vertices) - 2 for p in me.polygons), 'caras', len(me.polygons), 'verts', len(me.vertices), 'luces', len(blights), 'obst', len(obstacles))
# ---------------- luz ----------------
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES; sc.render.threads_mode = 'AUTO'
w = bpy.data.worlds.new('noche'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.035, 0.055, 0.12, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.3
moon = bpy.data.objects.new('luna', bpy.data.lights.new('luna', 'SUN')); moon.data.energy = 0.3; moon.data.color = (0.62, 0.74, 1.0); moon.data.angle = math.radians(2)
moon.rotation_euler = Vector((0.45, 0.55, -1.0)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(moon)   # desde el suroeste, alta
for x, y, z, pw, col in blights:
    l = bpy.data.objects.new('f', bpy.data.lights.new('f', 'POINT')); l.data.energy = pw; l.data.color = col; l.data.shadow_soft_size = 0.12
    l.location = (x, -z, y); sc.collection.objects.link(l)
sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False; sc.render.bake.margin = 2
bpy.ops.object.bake(type='DIFFUSE')
a = np.empty(LM * LM * 4, np.float32); img.pixels.foreach_get(a); np.save(OUT + 'lm.npy', a.reshape(LM, LM, 4)[::-1, :, :3])
me.uv_layers.active = me.uv_layers['UVMap']
bpy.ops.export_scene.gltf(filepath=OUT + 'calle.glb', export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_materials='EXPORT', export_image_format='NONE', export_texcoords=True, export_normals=True, export_tangents=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
bpy.ops.wm.save_as_mainfile(filepath=OUT + 'calle.blend')
