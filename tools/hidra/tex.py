import numpy as np
from PIL import Image
D = '/root/malagar-3d/hidra/'; OUT = '/root/malagar-juego/public/hidra/'
import os; os.makedirs(OUT, exist_ok=True)
N = np.load(D + 'bake_N.npy'); C = np.load(D + 'bake_C.npy'); A = np.load(D + 'bake_A.npy')[..., 0]
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, 1) ** (1 / 2.4) - 0.055)
ident = np.round(srgb(C[..., 0]) * 255 / 60).astype(int).clip(0, 4)       # 0 piel, 1 cuerno, 2 diente, 3 ojo, 4 boca
groove = np.clip(srgb(C[..., 1]), 0, 1)
S = N.shape[0]; rng = np.random.default_rng(2)
noise = np.asarray(Image.fromarray((rng.random((S // 8, S // 8)) * 255).astype('uint8')).resize((S, S), Image.BICUBIC), np.float32) / 255
ao = np.clip(A, 0, 1) ** 1.3
base = np.zeros((S, S, 3), np.float32)
skin = np.array([0.3, 0.13, 0.085]) * (0.7 + 0.6 * noise[..., None]); skin = skin * (0.45 + 0.55 * ao[..., None]) * (1 - 0.6 * groove[..., None])
pal = {1: (0.075, 0.06, 0.055), 2: (0.78, 0.7, 0.52), 3: (0.9, 0.6, 0.1), 4: (0.3, 0.04, 0.015)}
base[:] = skin
for k, c in pal.items(): base[ident == k] = (np.array(c) * (0.45 + 0.55 * ao[..., None]))[ident == k]
hot = np.zeros((S, S), np.float32); hot[ident == 3] = 1.0; hot[ident == 4] = 0.5
mask = np.stack([ao, groove * (ident == 0), hot], -1)
Image.fromarray((np.clip(base, 0, 1) ** (1 / 2.2) * 255).astype('uint8')).save(OUT + 'color.webp', quality=90)
Image.fromarray((np.clip(N, 0, 1) * 255).astype('uint8')).save(OUT + 'normal.webp', quality=92)
Image.fromarray((np.clip(mask, 0, 1) * 255).astype('uint8')).save(OUT + 'mascara.webp', lossless=True)
print({k: int((ident == k).sum()) for k in range(5)}, [os.path.getsize(OUT + f) // 1024 for f in os.listdir(OUT)])
