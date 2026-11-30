"""Versión de juego del modelo hi: malla reducida + UV nuevas + color y normales horneados desde la hi.
Uso: blender -b --python bl_enemy.py -- hi.glb salida.glb tris tex
Sale con altura 1.0, pies en y=0, centrado en x/z (glTF: Y arriba, mira a +Z)."""
import bpy, sys, mathutils, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
src, dst, target, tex = a[0], a[1], int(a[2]), int(a[3])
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
s = 1.0 / (mx[2] - mn[2])
hi.data.transform(mathutils.Matrix.Scale(s, 4) @ mathutils.Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2])))
hi.data.update()
bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); bpy.context.view_layer.objects.active = hi
bpy.ops.object.duplicate(); low = bpy.context.view_layer.objects.active; low.name = 'croc'
r = low.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = float(a[4]) if len(a) > 4 else 0.005; bpy.ops.object.modifier_apply(modifier='r')
print('REMESH tris', sum(len(p.vertices) - 2 for p in low.data.polygons))
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
for _ in range(3):
    if tris(low) <= target * 1.05: break
    m = low.modifiers.new('d', 'DECIMATE'); m.ratio = target / tris(low); bpy.ops.object.modifier_apply(modifier='d')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.mesh.normals_make_consistent(inside=False)
while low.data.uv_layers: low.data.uv_layers.remove(low.data.uv_layers[0])
low.data.uv_layers.new(name='UV0')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth()
print('LOW tris', tris(low), 'verts', len(low.data.vertices))
# El pase de color difuso sale negro en superficies metálicas: se quita el metal de la alta antes de hornear
for hm in hi.data.materials:
    for n in hm.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            for l in list(n.inputs['Metallic'].links): hm.node_tree.links.remove(l)
            n.inputs['Metallic'].default_value = 0.0
lm = bpy.data.materials.new('croc_mat'); lm.use_nodes = True; low.data.materials.clear(); low.data.materials.append(lm)
ln = lm.node_tree; lb = [n for n in ln.nodes if n.type == 'BSDF_PRINCIPLED'][0]
def target_img(n, cs):
    im = bpy.data.images.new(n, tex, tex, alpha=False); im.colorspace_settings.name = cs
    t = ln.nodes.new('ShaderNodeTexImage'); t.image = im
    for x in ln.nodes: x.select = False
    ln.nodes.active = t; t.select = True
    return im, t
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = 0.015; sc.render.bake.max_ray_distance = 0.04; sc.render.bake.margin = 8
bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
def bake(kind, n, cs, **kw):
    im, t = target_img(n, cs); sc.cycles.samples = 2
    bpy.ops.object.bake(type=kind, **kw); im.pack(); return im, t
bc, tbc = bake('DIFFUSE', 'croc_color', 'sRGB', pass_filter={'COLOR'})
nm, tnm = bake('NORMAL', 'croc_normal', 'Non-Color')
ln.links.new(tbc.outputs['Color'], lb.inputs['Base Color'])
nmn = ln.nodes.new('ShaderNodeNormalMap'); ln.links.new(tnm.outputs['Color'], nmn.inputs['Color']); ln.links.new(nmn.outputs[0], lb.inputs['Normal'])
lb.inputs['Metallic'].default_value = 0.0; lb.inputs['Roughness'].default_value = 0.7
bpy.data.objects.remove(hi)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='WEBP', use_selection=True, export_yup=True)
print('EXPORTED', dst)
