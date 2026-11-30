import numpy as np, sys
from PIL import Image
a = np.load('/root/malagar-3d/calle/lm.npy'); print('p50', np.percentile(a, 50), 'p99', np.percentile(a, 99), 'p99.9', np.percentile(a, 99.9))
b = np.clip(a / 3.0, 0, 1) ** (1 / 2.2)
Image.fromarray((b * 255).astype('uint8')).save('/root/malagar-juego/public/calle/luz.webp', quality=90)
