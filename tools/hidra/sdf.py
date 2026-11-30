"""Cabeza y mandíbula de la hidra como campo de distancias (uniones suaves) -> malla de alta con color por vértice.
Coordenadas: x lateral, y arriba, z hacia delante (morro). Origen de la cabeza = unión con el cuello."""
import numpy as np, sys
from scipy.spatial import cKDTree
from skimage import measure
import trimesh
VOX = float(sys.argv[1]) if len(sys.argv) > 1 else 0.006
rng = np.random.default_rng(4)
LISA = len(sys.argv) > 2 and sys.argv[2] == 'lisa'   # sin escamas: base limpia para la malla de baja
SUF = '_lisa' if LISA else '_hi'
f32 = np.float32

def grid(lo, hi):
    ax = [np.arange(lo[i], hi[i] + VOX, VOX, dtype=f32) for i in range(3)]
    return np.meshgrid(*ax, indexing='ij'), ax
def ell(P, c, r):
    q = np.sqrt(((P[0] - c[0]) / r[0]) ** 2 + ((P[1] - c[1]) / r[1]) ** 2 + ((P[2] - c[2]) / r[2]) ** 2)
    return (q - 1) * min(r)
def cap(P, a, b, ra, rb, rings=0.0):
    a = np.array(a, f32); b = np.array(b, f32); ab = b - a
    t = np.clip(((P[0] - a[0]) * ab[0] + (P[1] - a[1]) * ab[1] + (P[2] - a[2]) * ab[2]) / (ab @ ab), 0, 1)
    d = np.sqrt((P[0] - a[0] - t * ab[0]) ** 2 + (P[1] - a[1] - t * ab[1]) ** 2 + (P[2] - a[2] - t * ab[2]) ** 2)
    r = ra + (rb - ra) * t
    if rings: r = r * (1 + 0.07 * np.sin(t * rings))
    return d - r
def chain(P, pts, rad, rings=0.0):
    d = None
    for i in range(len(pts) - 1):
        c = cap(P, pts[i], pts[i + 1], rad[i], rad[i + 1], rings)
        d = c if d is None else np.minimum(d, c)
    return d
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)

class Part:
    """Acumula el campo y qué material manda en cada punto (0 piel, 1 cuerno, 2 diente, 3 ojo, 4 boca)."""
    def __init__(s, shape): s.d = np.full(shape, 9, f32); s.m = np.zeros(shape, np.uint8)
    def add(s, d, mat, k=0.0):
        s.m[d < s.d] = mat
        s.d = smin(s.d, d, k) if k else np.minimum(s.d, d)
    def cut(s, d, k=0.02, mat=None):
        if mat is not None: s.m[(-d > s.d - 0.004)] = mat
        s.d = smax(s.d, -d, k)

def scales(P, d, m, cell=0.075, depth=0.012):
    """Escamas: celdas de Voronoi estiradas a lo largo del morro; los surcos se hunden y guardan el brillo de lava."""
    band = (np.abs(d) < 0.03) & (m == 0)
    pts = np.stack([P[0][band], P[1][band], P[2][band] * 0.62], 1)
    lo, hi = pts.min(0), pts.max(0)
    n = int(np.prod((hi - lo) / cell) * 1.6)
    seeds = rng.random((n, 3)).astype(f32) * (hi - lo) + lo
    dd, _ = cKDTree(seeds).query(pts, k=2, workers=4)
    edge = (dd[:, 1] - dd[:, 0]).astype(f32)
    groove = np.clip(1 - edge / 0.013, 0, 1) ** 1.5
    dome = np.clip(dd[:, 0] / cell, 0, 1).astype(f32)
    dnew = d.copy(); dnew[band] += groove * depth + dome * 0.006 - 0.004
    g = np.zeros(d.shape, f32); g[band] = np.clip(1 - edge / 0.011, 0, 1) ** 1.5
    return dnew, g

def mesh(P, ax, d, m, g, name, origin=(0, 0, 0)):
    v, f, _, _ = measure.marching_cubes(d, 0.0, spacing=(VOX,) * 3)
    idx = np.clip(np.round(v / VOX).astype(int), 0, np.array(d.shape) - 1)
    mat = m[idx[:, 0], idx[:, 1], idx[:, 2]]; gl = g[idx[:, 0], idx[:, 1], idx[:, 2]]
    v = v + np.array([ax[0][0], ax[1][0], ax[2][0]]) - np.array(origin)
    # manchas de calor de baja frecuencia: no todos los surcos brillan igual
    k = np.sin(v[:, 0] * 7 + 1.3) * np.sin(v[:, 1] * 9 + 0.4) * np.sin(v[:, 2] * 6 + 2.1)
    heat = np.clip(0.3 + 1.6 * k - (v[:, 1] + origin[1]) * 1.2, 0.0, 1)
    col = np.zeros((len(v), 4), np.uint8); col[:, 3] = 255
    col[:, 0] = np.array([0, 60, 120, 180, 240], np.uint8)[mat]          # R: material
    col[:, 1] = (gl * heat * 255 * (mat == 0)).astype(np.uint8)          # G: lava en los surcos
    t = trimesh.Trimesh(v, f, vertex_colors=col, process=False); assert t.volume > 0
    t.export(name); print(name, 'tris', len(f), 'ext', t.extents.round(2))

def teeth(part, P, zs, xf, y0, sign, lens):
    for z, L in zip(zs, lens):
        x = xf(z)
        part.add(cap(P, (x, y0, z), (x * 0.96, y0 + sign * L, z + 0.025), 0.016 + L * 0.12, 0.007), 2, 0.012)

# ------------------------- cabeza -------------------------
(P, ax) = grid((-0.66, -0.36, -1.0), (0.66, 0.66, 1.42)); P = [np.abs(P[0]), P[1], P[2]]
h = Part(P[0].shape)
h.add(ell(P, (0, 0.10, 0.12), (0.27, 0.22, 0.34)), 0)
h.add(ell(P, (0, -0.0, -0.2), (0.235, 0.225, 0.3)), 0, 0.1)
h.add(ell(P, (0, 0.07, 0.6), (0.2, 0.15, 0.36)), 0, 0.1)
h.add(ell(P, (0, 0.045, 0.98), (0.15, 0.115, 0.33)), 0, 0.08)
h.add(ell(P, (0, 0.05, 1.25), (0.125, 0.095, 0.12)), 0, 0.06)
h.add(cap(P, (0.11, 0.225, 0.66), (0.26, 0.27, 0.2), 0.045, 0.08), 0, 0.05)        # arco de la ceja
h.add(cap(P, (0.2, 0.02, 0.66), (0.31, 0.06, 0.1), 0.05, 0.095), 0, 0.06)          # pómulo
h.add(ell(P, (0.07, 0.115, 1.24), (0.052, 0.042, 0.075)), 0, 0.03)                 # fosa nasal
h.add(cap(P, (0, 0.175, 0.5), (0, 0.125, 1.16), 0.04, 0.028), 0, 0.05)             # cresta del morro
h.add(cap(P, (0.15, -0.04, 0.45), (0.1, -0.03, 1.2), 0.05, 0.04), 0, 0.04)         # labio
h.add(ell(P, (0.2, 0.17, -0.14), (0.14, 0.12, 0.22)), 0, 0.08)                     # gola
h.cut(ell(P, (0.222, 0.155, 0.46), (0.07, 0.06, 0.085)), 0.02)                     # cuenca del ojo
h.cut(ell(P, (0.08, 0.135, 1.325), (0.022, 0.02, 0.035)), 0.012, mat=4)            # orificio nasal
lip = -0.06 + 0.018 * np.sin(P[2] * 11.0) - 0.03 * np.clip((P[2] - 1.0) / 0.3, 0, 1)
mouth = smax(P[1] - lip, 0.16 - P[2], 0.05)                                        # todo lo que queda bajo la línea del labio
h.cut(mouth, 0.012, mat=4)
h.cut(ell(P, (0, -0.07, 0.72), (0.1, 0.08, 0.48)), 0.03, mat=4)                    # paladar
dh, gh = (h.d, np.zeros(h.d.shape, f32)) if LISA else scales(P, h.d, h.m); h.d = dh
h.add(ell(P, (0.2, 0.152, 0.47), (0.05, 0.047, 0.055)), 3)                         # ojo
xf = lambda z: 0.168 - 0.075 * np.clip((z - 0.4) / 0.85, 0, 1) ** 1.5
teeth(h, P, [0.42, 0.52, 0.62, 0.72, 0.84, 0.94, 1.04, 1.16, 1.25], xf, -0.055, -1, [0.06, 0.075, 0.07, 0.09, 0.15, 0.085, 0.08, 0.19, 0.09])
h.add(cap(P, (0.04, -0.075, 1.325), (0.04, -0.17, 1.35), 0.022, 0.007), 2, 0.012)
h.add(chain(P, [(0.2, 0.25, 0.02), (0.3, 0.43, -0.3), (0.37, 0.52, -0.62), (0.39, 0.5, -0.9)], [0.09, 0.07, 0.042, 0.01], rings=16), 1, 0.03)   # cuernos principales
h.add(chain(P, [(0.3, 0.03, 0.06), (0.47, 0.02, -0.2), (0.57, 0.08, -0.5)], [0.065, 0.042, 0.009], rings=12), 1, 0.03)                         # cuernos de mejilla
h.add(cap(P, (0.27, 0.27, 0.3), (0.37, 0.41, 0.08), 0.038, 0.008), 1, 0.025)
h.add(cap(P, (0.3, 0.12, -0.05), (0.46, 0.24, -0.36), 0.04, 0.008), 1, 0.025)
for a, b, r in (((0, 0.3, 0.3), (0, 0.48, 0.1), 0.042), ((0, 0.31, 0.06), (0, 0.53, -0.18), 0.045), ((0, 0.27, -0.18), (0, 0.45, -0.44), 0.04), ((0, 0.2, 0.74), (0, 0.3, 0.6), 0.028), ((0, 0.17, 0.95), (0, 0.25, 0.84), 0.022)):
    h.add(cap(P, a, b, r, 0.008), 1, 0.025)
mesh(P, ax, h.d, h.m, gh, 'cabeza' + SUF + '.ply')

# ------------------------- mandíbula (origen en la bisagra) -------------------------
(P, ax) = grid((-0.5, -0.5, -0.2), (0.5, 0.12, 1.36)); P = [np.abs(P[0]), P[1], P[2]]
j = Part(P[0].shape)
j.add(ell(P, (0, -0.15, 0.62), (0.175, 0.09, 0.5)), 0)
j.add(ell(P, (0, -0.16, 1.1), (0.12, 0.08, 0.15)), 0, 0.06)
j.add(cap(P, (0.19, -0.13, 0.55), (0.25, -0.07, 0.12), 0.05, 0.09), 0, 0.06)
j.add(cap(P, (0, -0.2, 0.3), (0, -0.2, 0.9), 0.07, 0.05), 0, 0.06)                 # garganta
top = -0.09 + 0.018 * np.sin(P[2] * 11.0 + 3.14) - 0.03 * np.clip((P[2] - 1.0) / 0.3, 0, 1)
j.cut(top - P[1], 0.012, mat=4)
j.cut(ell(P, (0, -0.09, 0.66), (0.105, 0.055, 0.44)), 0.025, mat=4)
dj, gj = (j.d, np.zeros(j.d.shape, f32)) if LISA else scales(P, j.d, j.m); j.d = dj
j.add(cap(P, (0, -0.13, 0.25), (0, -0.105, 0.98), 0.05, 0.028), 4, 0.02)           # lengua
xj = lambda z: 0.15 - 0.07 * np.clip((z - 0.4) / 0.85, 0, 1) ** 1.5
teeth(j, P, [0.47, 0.57, 0.67, 0.78, 0.89, 0.99, 1.1, 1.2], xj, -0.09, 1, [0.06, 0.07, 0.065, 0.085, 0.075, 0.16, 0.08, 0.1])
j.add(cap(P, (0.07, -0.21, 1.02), (0.1, -0.36, 0.86), 0.035, 0.008), 1, 0.025)
j.add(cap(P, (0.24, -0.13, 0.26), (0.35, -0.26, 0.0), 0.04, 0.008), 1, 0.025)
j.add(cap(P, (0, -0.23, 0.75), (0, -0.36, 0.58), 0.035, 0.008), 1, 0.025)
mesh(P, ax, j.d, j.m, gj, 'mandibula' + SUF + '.ply', origin=(0, -0.1, 0.2))
