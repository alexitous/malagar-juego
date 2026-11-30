"""Alta -> baja con mapas horneados (normales, AO, color por vértice) y GLB sin materiales."""
import bpy, sys, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
SIZE, TH, TJ = int(a[0]), int(a[1]), int(a[2])
D = '/root/malagar-3d/hidra/'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24
def load(p, name):
    bpy.ops.wm.ply_import(filepath=D + p); o = bpy.context.selected_objects[0]; o.name = name
    for pl in o.data.polygons: pl.use_smooth = True
    return o
hi = [load('cabeza_hi.ply', 'CabezaHi'), load('mandibula_hi.ply', 'MandibulaHi')]
mh = bpy.data.materials.new('hi'); mh.use_nodes = True; nt = mh.node_tree; nt.nodes.clear()
vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(vc.outputs['Color'], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
low = []
for o, n, t in zip(hi, ('Cabeza', 'Mandibula'), (TH, TJ)):
    o.data.materials.append(mh)
    l = load(n.lower() + '_lisa.ply', n); l.data.name = n
    bpy.ops.object.select_all(action='DESELECT'); l.select_set(True); bpy.context.view_layer.objects.active = l
    m = l.modifiers.new('d', 'DECIMATE'); m.ratio = t / len(l.data.polygons); bpy.ops.object.modifier_apply(modifier='d')
    l.data.materials.clear(); low.append(l)
imgs = {k: bpy.data.images.new(k, SIZE, SIZE, alpha=False, float_buffer=(k != 'N')) for k in ('N', 'C', 'A')}
imgs['N'].colorspace_settings.name = 'Non-Color'
ml = bpy.data.materials.new('low'); ml.use_nodes = True; tn = ml.node_tree.nodes.new('ShaderNodeTexImage'); ml.node_tree.nodes.active = tn
bpy.ops.object.select_all(action='DESELECT')
for l in low: l.data.materials.append(ml); l.select_set(True)
bpy.context.view_layer.objects.active = low[0]
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.4, island_margin=0.006, area_weight=0.0)
bpy.ops.object.mode_set(mode='OBJECT')
bk = sc.render.bake; bk.use_selected_to_active = True; bk.cage_extrusion = 0.02; bk.max_ray_distance = 0.045; bk.margin = 8
for kind, key in (('NORMAL', 'N'), ('EMIT', 'C'), ('AO', 'A')):
    tn.image = imgs[key]
    for i, (h, l) in enumerate(zip(hi, low)):
        bpy.ops.object.select_all(action='DESELECT'); h.select_set(True); l.select_set(True); bpy.context.view_layer.objects.active = l
        bk.use_clear = i == 0
        bpy.ops.object.bake(type=kind)
    px = np.empty(SIZE * SIZE * 4, np.float32); imgs[key].pixels.foreach_get(px); np.save(D + f'bake_{key}.npy', px.reshape(SIZE, SIZE, 4)[::-1, :, :3])
for l in low:
    l.data.materials.clear()
    print('RESULT', l.name, 'tris', len(l.data.polygons), 'verts', len(l.data.vertices))
    for at in list(l.data.color_attributes): l.data.color_attributes.remove(at)
bpy.ops.object.select_all(action='DESELECT')
for l in low: l.select_set(True)
bpy.ops.export_scene.gltf(filepath=D + 'hidra.glb', export_format='GLB', use_selection=True, export_yup=False, export_apply=True, export_materials='NONE', export_normals=True, export_tangents=False, export_texcoords=True)
