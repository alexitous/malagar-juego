"""Paso 1: malla de juego de Crocodile a partir de la de TRELLIS.2.
remallado por vóxeles (la malla original no es cerrada y Decimate la destroza) -> reducción -> UV nuevas
-> color copiado del punto MÁS CERCANO de la malla alta (no por rayos: el abrigo es una lámina fina y los rayos fallan).
Uso: blender -b -P bl_low.py -- hi.glb salida.blend tris tex altura
Resultado: objeto 'Croc' de pie en el origen, mirando a -Y (convención de Blender, sale a +Z en glTF), altura en metros."""
import bpy, sys, math, mathutils, numpy as np, time
from mathutils.bvhtree import BVHTree
a = sys.argv[sys.argv.index('--') + 1:]
src, dst, target, tex, height = a[0], a[1], int(a[2]), int(a[3]), float(a[4])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in bpy.context.scene.objects: o.select_set(o in ms)
bpy.context.view_layer.objects.active = ms[0]
if len(ms) > 1: bpy.ops.object.join()
hi = bpy.context.view_layer.objects.active; hi.name = 'hi'
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
vs = np.array([v.co[:] for v in hi.data.vertices]); mn, mx = vs.min(0), vs.max(0)
s = height / (mx[2] - mn[2])
hi.data.transform(mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2])))
hi.data.update()
# --- malla baja ---
bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); bpy.context.view_layer.objects.active = hi
mode = a[5] if len(a) > 5 else ''
if mode == 'voxel':  # 1a: solo remallado por vóxeles -> PLY para reducir con pymeshlab (reduce_ml.py)
    bpy.ops.object.duplicate(); low = bpy.context.view_layer.objects.active
    # la ropa de TRELLIS son láminas abiertas: se engruesan antes para que el remallado no abra agujeros
    so = low.modifiers.new('s', 'SOLIDIFY'); so.thickness = 0.006 * height; so.offset = 0.0; so.use_even_offset = False; bpy.ops.object.modifier_apply(modifier='s')
    r = low.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.004 * height; bpy.ops.object.modifier_apply(modifier='r')
    bpy.ops.object.select_all(action='DESELECT'); low.select_set(True)
    bpy.ops.wm.ply_export(filepath=dst, export_selected_objects=True, export_uv=False, export_normals=False, export_colors='NONE', export_triangulated_mesh=True)
    print('VOXEL PLY', dst); sys.exit(0)
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
# 1c: malla reducida por pymeshlab
before = set(bpy.data.objects)
bpy.ops.wm.ply_import(filepath=mode)
low = [o for o in bpy.data.objects if o not in before][0]; low.name = 'Croc'
bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); bpy.context.view_layer.objects.active = low
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.mesh.normals_make_consistent(inside=False)
while low.data.uv_layers: low.data.uv_layers.remove(low.data.uv_layers[0])
low.data.uv_layers.new(name='UV0')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0)
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=0.002, rotate=True, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth()
print('LOW tris', tris(low), 'verts', len(low.data.vertices))

# --- color por punto más cercano ---
def mesh_arrays(o):
    me = o.data; me.calc_loop_triangles()
    lt = me.loop_triangles
    V = np.empty(len(me.vertices) * 3, np.float64); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    T = np.empty(len(lt) * 3, np.int64); lt.foreach_get('vertices', T); T = T.reshape(-1, 3)
    L = np.empty(len(lt) * 3, np.int64); lt.foreach_get('loops', L); L = L.reshape(-1, 3)
    UV = np.empty(len(me.loops) * 2, np.float64); me.uv_layers[0].data.foreach_get('uv', UV); UV = UV.reshape(-1, 2)
    return V, T, UV[L]
hV, hT, hUV = mesh_arrays(hi)
lV, lT, lUV = mesh_arrays(low)
mat = hi.data.materials[0]
bsdf = [n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'][0]
n = bsdf.inputs['Base Color'].links[0].from_node
while n.type != 'TEX_IMAGE': n = [i for i in n.inputs if i.links][0].links[0].from_node
img = n.image; W, H = img.size
P = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(P); P = P.reshape(H, W, 4)
print('HI tex', img.name, W, H)
bvh = BVHTree.FromPolygons([tuple(v) for v in hV], [tuple(t) for t in hT])
t0 = time.time()
pos, pix, tri = [], [], []
for k in range(len(lT)):
    uv = lUV[k] * tex - 0.5; p3 = lV[lT[k]]
    x0, y0 = np.floor(uv.min(0)).astype(int); x1, y1 = np.ceil(uv.max(0)).astype(int)
    xs, ys = np.meshgrid(np.arange(max(x0, 0), min(x1, tex - 1) + 1), np.arange(max(y0, 0), min(y1, tex - 1) + 1))
    q = np.stack([xs.ravel(), ys.ravel()], 1).astype(np.float64)
    if not len(q): continue
    a_, b_, c_ = uv; v0, v1 = b_ - a_, c_ - a_; d = v0[0] * v1[1] - v1[0] * v0[1]
    if abs(d) < 1e-12: continue
    w = q - a_; l1 = (w[:, 0] * v1[1] - v1[0] * w[:, 1]) / d; l2 = (v0[0] * w[:, 1] - w[:, 0] * v0[1]) / d; l0 = 1 - l1 - l2
    ok = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
    if not ok.any(): continue
    pos.append(l0[ok, None] * p3[0] + l1[ok, None] * p3[1] + l2[ok, None] * p3[2]); pix.append(q[ok].astype(np.int64)); tri.append(np.full(ok.sum(), k))
pos = np.concatenate(pos); pix = np.concatenate(pix); tri = np.concatenate(tri)
low.data.calc_loop_triangles(); TN = np.empty(len(lT) * 3); low.data.loop_triangles.foreach_get('normal', TN); TN = TN.reshape(-1, 3)
nrm = TN[tri]
print('texels', len(pos), 'raster s', round(time.time() - t0, 1))

def sample(loc, idx):
    A, B, C = hV[hT[idx, 0]], hV[hT[idx, 1]], hV[hT[idx, 2]]
    v0, v1, v2 = B - A, C - A, loc - A
    d00 = (v0 * v0).sum(1); d01 = (v0 * v1).sum(1); d11 = (v1 * v1).sum(1); d20 = (v2 * v0).sum(1); d21 = (v2 * v1).sum(1)
    den = np.maximum(d00 * d11 - d01 * d01, 1e-20)
    bv = (d11 * d20 - d01 * d21) / den; bw = (d00 * d21 - d01 * d20) / den; bu = 1 - bv - bw
    uv = bu[:, None] * hUV[idx, 0] + bv[:, None] * hUV[idx, 1] + bw[:, None] * hUV[idx, 2]
    fx = np.clip(uv[:, 0] * W - 0.5, 0, W - 1.001); fy = np.clip(uv[:, 1] * H - 0.5, 0, H - 1.001)
    ix, iy = fx.astype(int), fy.astype(int); tx, ty = (fx - ix)[:, None], (fy - iy)[:, None]
    return P[iy, ix] * (1 - tx) * (1 - ty) + P[iy, ix + 1] * tx * (1 - ty) + P[iy + 1, ix] * (1 - tx) * ty + P[iy + 1, ix + 1] * tx * ty

# 1) lo VISIBLE: la malla de TRELLIS tiene capas interiores (cuerpo bajo la ropa) con otros colores, así que el punto
#    más cercano a veces cae dentro. Para cada texel y cada dirección de vista de cara a su normal se lanza un rayo
#    desde fuera hacia el texel; si lo primero que toca la malla alta está junto al texel, ese color vale.
dirs = []
for el in (-35, 0, 35, 70):
    n_az = {-35: 6, 0: 10, 35: 8, 70: 4}[el]
    for k in range(n_az):
        az = 2 * math.pi * (k + (0.5 if el in (35, -35) else 0)) / n_az; ce = math.cos(math.radians(el))
        dirs.append((ce * math.cos(az), ce * math.sin(az), math.sin(math.radians(el))))
dirs.append((0, 0, 1)); dirs = np.array(dirs)
tol = 0.015 * height
acc = np.zeros((len(pos), 4)); wsum = np.zeros(len(pos))
for d in dirs:
    cosv = np.abs(nrm @ d)  # sin fiarse del signo de la normal
    sel = np.nonzero(cosv > 0.25)[0]
    D = mathutils.Vector(-d); hits_i, hits_loc, hits_f = [], [], []
    for i in sel:
        p = pos[i]; o = mathutils.Vector(p + d * 3.0)
        l, _, f, _ = bvh.ray_cast(o, D, 3.0 + tol)
        if l is not None and (l - mathutils.Vector(p)).length < tol:
            hits_i.append(i); hits_loc.append(l[:]); hits_f.append(f)
    if hits_i:
        hi_ = np.array(hits_i); w = cosv[hi_] ** 4
        acc[hi_] += sample(np.array(hits_loc), np.array(hits_f)) * w[:, None]; wsum[hi_] += w
    print('view', np.round(d, 2), 'cand', len(sel), 'hit', len(hits_i), round(time.time() - t0, 1))
vis = wsum > 0
col = np.zeros((len(pos), 4), np.float32)
col[vis] = acc[vis] / wsum[vis, None]
# 2) lo que no se ve desde ninguna dirección (axilas, interior): punto más cercano
rest = np.nonzero(~vis)[0]
loc = np.empty((len(rest), 3)); idx = np.empty(len(rest), np.int64)
for j, i in enumerate(rest):
    l, _, f, _ = bvh.find_nearest(mathutils.Vector(pos[i])); loc[j] = l; idx[j] = f
if len(rest): col[rest] = sample(loc, idx)
import os
if os.environ.get('DBG'): col[:] = 0; col[vis, 1] = 1; col[~vis, 0] = 1; col[:, 3] = 1
print('visible', int(vis.sum()), 'nearest', len(rest), 'bake s', round(time.time() - t0, 1))
out = np.zeros((tex, tex, 4), np.float32); filled = np.zeros((tex, tex), bool)
out[pix[:, 1], pix[:, 0]] = col; filled[pix[:, 1], pix[:, 0]] = True
for _ in range(12):  # margen: rellena huecos con la media de los vecinos
    acc = np.zeros_like(out); cnt = np.zeros((tex, tex), np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        acc += np.roll(np.roll(out * filled[..., None], dy, 0), dx, 1); cnt += np.roll(np.roll(filled, dy, 0), dx, 1)
    new = (~filled) & (cnt > 0)
    out[new] = acc[new] / cnt[new, None]; filled |= new
out[..., 3] = 1
im = bpy.data.images.new('croc_color', tex, tex, alpha=False); im.colorspace_settings.name = 'sRGB'
im.pixels.foreach_set(out.ravel()); im.pack()
lm = bpy.data.materials.new('croc_mat'); lm.use_nodes = True
low.data.materials.clear(); low.data.materials.append(lm)
nt = lm.node_tree; lb = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; nt.links.new(t.outputs['Color'], lb.inputs['Base Color'])
lb.inputs['Metallic'].default_value = 0.0; lb.inputs['Roughness'].default_value = 0.75
print('bake s', round(time.time() - t0, 1))
bpy.data.objects.remove(hi)
for i in list(bpy.data.images):
    if i != im: bpy.data.images.remove(i)
bpy.ops.wm.save_as_mainfile(filepath=dst)
print('SAVED', dst)
