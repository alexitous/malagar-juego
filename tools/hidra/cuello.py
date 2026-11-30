"""Piel del cuello de la hidra como textura repetible: escamas en los flancos, quillas en el lomo y placas en el vientre.
u = a lo largo del cuello, v = alrededor (0.25 lomo, 0.75 vientre). Salen color, normales y máscara (AO, lava, -)."""
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
S = 512; OUT = '/root/malagar-juego/public/hidra/'
rng = np.random.default_rng(11)
v, u = np.meshgrid((np.arange(S) + 0.5) / S, (np.arange(S) + 0.5) / S, indexing='ij')   # filas = v, columnas = u
ss = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
def tnoise(n):                      # ruido suave repetible
    g = rng.random((n, n)); g = np.pad(g, 2, mode='wrap')
    return np.asarray(Image.fromarray((g * 255).astype('uint8')).resize(((n + 4) * S // n, (n + 4) * S // n), Image.BICUBIC), np.float32)[2 * S // n:2 * S // n + S, 2 * S // n:2 * S // n + S] / 255
# --- flancos: Voronoi periódico, escamas imbricadas ---
G = 11
jit = rng.random((G, G, 2)) * 0.7 + 0.15
gu, gv = u * G, v * G; iu, iv = np.floor(gu).astype(int), np.floor(gv).astype(int)
f1 = np.full((S, S), 9.0); f2 = np.full((S, S), 9.0); du1 = np.zeros((S, S))
for dj in (-1, 0, 1):
    for di in (-1, 0, 1):
        cu, cv = iu + di, iv + dj
        p = jit[cv % G, cu % G]
        ru, rv = cu + p[..., 0] - gu, (cv + p[..., 1] - gv) * 1.25
        d = np.sqrt(ru * ru + rv * rv)
        closer = d < f1
        f2 = np.where(closer, f1, np.minimum(f2, d)); du1 = np.where(closer, ru, du1); f1 = np.where(closer, d, f1)
edge = f2 - f1
h_fl = ss(0.0, 0.28, edge) * (0.55 + 0.45 * np.clip(0.5 - du1 * 0.9, 0, 1))      # más alta hacia la cola de cada escama
g_fl = 1 - ss(0.0, 0.1, edge)
# --- vientre: placas transversales que se solapan ---
NB = 7; hu = (u * NB) % 1.0
h_be = 0.5 + 0.5 * (1 - hu) ** 0.55 * ss(0.0, 0.06, hu)
g_be = 1 - ss(0.0, 0.07, np.minimum(hu, 1 - hu) * 1.0)
w_be = ss(0.15, 0.11, np.abs(v - 0.75))
# --- lomo: quillas en rombo ---
ND = 5; hd = (u * ND) % 1.0; dv = np.abs(v - 0.25) / 0.07
keel = np.clip(1 - dv - np.abs(hd - 0.45) * 1.5, 0, 1)
h_do = 0.55 + 0.75 * keel ** 0.7
w_do = ss(1.0, 0.75, dv + np.abs(hd - 0.45) * 1.2)
h = h_fl * (1 - w_be) + h_be * w_be; h = h * (1 - w_do) + h_do * w_do
groove = (g_fl * (1 - w_be) + g_be * w_be) * (1 - w_do) + (1 - ss(0.75, 1.0, dv + np.abs(hd - 0.45) * 1.2)) * w_do * 0.0
edge_be = ss(0.03, 0.0, np.abs(np.abs(v - 0.75) - 0.13)); groove = np.maximum(groove, edge_be * 0.8); h = h * (1 - 0.6 * edge_be)
h = h + (tnoise(32) - 0.5) * 0.06 + (tnoise(64) - 0.5) * 0.04
h = ndi.gaussian_filter(h, 1.0, mode='wrap')
# --- mapas ---
K = 34.0
dhu = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * S / 2 / K; dhv = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * S / 2 / K
n = np.stack([-dhu, -dhv, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
ao = np.clip(0.62 + (h - ndi.gaussian_filter(h, 9, mode='wrap')) * 1.5, 0, 1)
heatn = ss(0.42, 0.68, tnoise(4))
lava = np.clip(groove ** 1.6 * (0.18 + 0.82 * heatn) * (1 + 0.7 * w_be), 0, 1)
tone = 0.7 + 0.6 * tnoise(24)
skin = np.array([0.3, 0.13, 0.085])[None, None] * tone[..., None]
belly = np.array([0.4, 0.2, 0.11])[None, None] * tone[..., None]
dors = np.array([0.1, 0.075, 0.065])[None, None]
col = skin * (1 - w_be[..., None]) + belly * w_be[..., None]; col = col * (1 - (w_do * keel)[..., None] * 0.8) + dors * (w_do * keel)[..., None] * 0.8
col = col * (0.45 + 0.55 * ao[..., None]) * (1 - 0.6 * groove[..., None])
Image.fromarray((np.clip(col, 0, 1) ** (1 / 2.2) * 255).astype('uint8')).save(OUT + 'cuello_color.webp', quality=90)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype('uint8')).save(OUT + 'cuello_normal.webp', quality=92)
Image.fromarray((np.stack([ao, lava, np.zeros_like(ao)], -1) * 255).astype('uint8')).save(OUT + 'cuello_mascara.webp', lossless=True)
Image.fromarray((np.clip(np.concatenate([np.clip(col, 0, 1) ** (1 / 2.2), n * 0.5 + 0.5, np.stack([ao, lava, lava * 0], -1)], 1), 0, 1) * 255).astype('uint8')).save('/root/malagar-3d/hidra/cuello_prev.png')
