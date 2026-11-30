"""Paso 2: esqueleto, pesos y animaciones de Crocodile; exporta public/croc.glb.
Animaciones: Universal Animation Library de Quaternius (CC0), reorientadas al esqueleto propio:
cada hueso del destino sigue en el espacio del mundo la DIRECCIÓN del hueso fuente, medida desde una pose de
referencia en la que la fuente apunta igual que el destino en reposo (así no importa que la fuente esté en T y
Crocodile con los brazos caídos y el garfio adelante).
Uso: blender -b -P bl_rig.py -- croc_low.blend ual1.glb ual2.glb salida.glb [previas_dir]"""
import bpy, sys, math, numpy as np
from mathutils import Vector, Matrix, Quaternion
a = sys.argv[sys.argv.index('--') + 1:]
src_blend, ual1, ual2, dst = a[:4]
prev_dir = a[4] if len(a) > 4 else None
bpy.ops.wm.open_mainfile(filepath=src_blend)
low = bpy.data.objects['Croc']
H = max(v.co.z for v in low.data.vertices)  # altura (los pies están en z=0)

# --- articulaciones medidas en las vistas de frente y de lado (unidades: altura 1, z centrada) ---
J = dict(
    pelvis=(0, -.05, .07), spine_01=(0, -.05, .13), spine_02=(0, -.055, .19), spine_03=(0, -.065, .25),
    neck_01=(0, -.075, .33), Head=(0, -.078, .37), head_end=(0, -.075, .50),
    clavicle_l=(.025, -.07, .30), upperarm_l=(.10, -.07, .28), lowerarm_l=(.135, -.085, .10), hand_l=(.085, -.15, .055), hand_end_l=(.065, -.32, -.06),
    clavicle_r=(-.025, -.07, .30), upperarm_r=(-.115, -.07, .28), lowerarm_r=(-.155, -.07, .135), hand_r=(-.15, -.09, .025), hand_end_r=(-.15, -.10, -.03),
    thigh_l=(.07, -.05, .05), calf_l=(.075, -.05, -.185), foot_l=(.10, -.04, -.41), ball_l=(.105, -.13, -.475), ball_end_l=(.105, -.19, -.48),
    thigh_r=(-.07, -.05, .05), calf_r=(-.08, -.05, -.185), foot_r=(-.105, -.04, -.41), ball_r=(-.11, -.13, -.475), ball_end_r=(-.11, -.19, -.48),
)
J = {k: Vector((x * H, y * H, (z + .5) * H)) for k, (x, y, z) in J.items()}
CH = [('pelvis', 'spine_01', None), ('spine_01', 'spine_02', 'pelvis'), ('spine_02', 'spine_03', 'spine_01'), ('spine_03', 'neck_01', 'spine_02'),
      ('neck_01', 'Head', 'spine_03'), ('Head', 'head_end', 'neck_01')]
for s in 'lr':
    CH += [(f'clavicle_{s}', f'upperarm_{s}', 'spine_03'), (f'upperarm_{s}', f'lowerarm_{s}', f'clavicle_{s}'), (f'lowerarm_{s}', f'hand_{s}', f'upperarm_{s}'),
           (f'hand_{s}', f'hand_end_{s}', f'lowerarm_{s}'), (f'thigh_{s}', f'calf_{s}', 'pelvis'), (f'calf_{s}', f'foot_{s}', f'thigh_{s}'),
           (f'foot_{s}', f'ball_{s}', f'calf_{s}'), (f'ball_{s}', f'ball_end_{s}', f'foot_{s}')]
NAMES = [c[0] for c in CH]
PARENT = {c[0]: c[2] for c in CH}

arm = bpy.data.armatures.new('CrocRig'); rig = bpy.data.objects.new('CrocRig', arm); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for n, t, p in CH:
    b = arm.edit_bones.new(n); b.head = J[n]; b.tail = J[t]; eb[n] = b
    if p: b.parent = eb[p]; b.use_connect = False
    # giro: eje Z del hueso hacia delante (-Y) en la medida de lo posible
    b.align_roll(Vector((0, -1, 0)) if abs((J[t] - J[n]).normalized().y) < 0.9 else Vector((0, 0, 1)))
bpy.ops.object.mode_set(mode='OBJECT')

# --- pesos por distancia a los huesos (el calor de huesos de Blender falla con esta malla) ---
# Cada vértice se reparte entre los huesos más cercanos; después el abrigo se quita de brazos y piernas (cuelga del
# tronco) y el garfio entero va con la mano. Al final se suavizan los pesos por la malla para que no haya cortes.
bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_NAME')
V = np.array([v.co[:] for v in low.data.vertices]); NV = len(V)
col = {n: i for i, n in enumerate(NAMES)}
def segdist(n):
    b = arm.bones[n]; A = np.array(b.head_local); B = np.array(b.tail_local); ab = B - A
    t = np.clip(((V - A) @ ab) / (ab @ ab), 0, 1); return np.linalg.norm(V - (A + t[:, None] * ab), axis=1)
D = np.stack([segdist(n) for n in NAMES], 1)
TRUNK = [col[n] for n in ('pelvis', 'spine_01', 'spine_02', 'spine_03')]
for s_ in 'lr':
    for n, lim in ((f'clavicle_{s_}', .05), (f'upperarm_{s_}', .045), (f'lowerarm_{s_}', .045), (f'hand_{s_}', .05),
                   (f'thigh_{s_}', .055), (f'calf_{s_}', .05), (f'foot_{s_}', .06), (f'ball_{s_}', .06)):
        far = D[:, col[n]] > lim * H
        if n == 'hand_l':  # el garfio va con la mano aunque quede lejos del hueso
            hk = (V[:, 1] < J['hand_l'].y + .02 * H) & (V[:, 2] < J['hand_l'].z + .05 * H) & (V[:, 0] > 0) & (D[:, col[n]] < .14 * H)
            far &= ~hk
        D[far, col[n]] = 9.0
dmin = D.min(1, keepdims=True)
W = np.exp(-(D - dmin) / (0.02 * H)) * (D < dmin + 0.06 * H)
hk = (V[:, 1] < J['hand_l'].y + .02 * H) & (V[:, 2] < J['hand_l'].z + .05 * H) & (V[:, 0] > 0) & (np.stack([segdist('hand_l')], 1)[:, 0] < .14 * H)
W[hk] = 0; W[hk, col['hand_l']] = 1
W /= W.sum(1, keepdims=True)
# suavizado por aristas (sin tocar el garfio)
E = np.array([e.vertices[:] for e in low.data.edges])
deg = np.bincount(E.ravel(), minlength=NV).astype(float)[:, None]
for _ in range(6):
    S_ = np.zeros_like(W); np.add.at(S_, E[:, 0], W[E[:, 1]]); np.add.at(S_, E[:, 1], W[E[:, 0]])
    Wn = 0.5 * W + 0.5 * S_ / np.maximum(deg, 1)
    Wn[hk] = W[hk]; W = Wn
print('weights: hook verts', int(hk.sum()), 'max bone share', {n: int((W.argmax(1) == col[n]).sum()) for n in NAMES})
# máximo 4 influencias
idx = np.argsort(-W, 1)[:, 4:]; np.put_along_axis(W, idx, 0, 1); W /= W.sum(1, keepdims=True)
low.vertex_groups.clear()
gs = [low.vertex_groups.new(name=n) for n in NAMES]
for k, g in enumerate(gs):
    nz = np.nonzero(W[:, k] > 0.003)[0]
    for i in nz: g.add([int(i)], float(W[i, k]), 'REPLACE')

# --- fuente: UAL1 (y las acciones de UAL2) ---
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=ual1)
S = [o for o in bpy.data.objects if o not in before and o.type == 'ARMATURE'][0]
for o in [o for o in bpy.data.objects if o not in before and o.type == 'MESH']: bpy.data.objects.remove(o)
acts1 = {x.name for x in bpy.data.actions}
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=ual2)
for o in [o for o in bpy.data.objects if o not in before]: bpy.data.objects.remove(o)
def act(name, second=False):
    c = [x for x in bpy.data.actions if x.name.split('.')[0] == name]
    return c[0]
SB = S.data.bones
SMW = S.matrix_world.copy()
SCH = {'pelvis': 'spine_01', 'spine_01': 'spine_02', 'spine_02': 'spine_03', 'spine_03': 'neck_01', 'neck_01': 'Head'}
for s in 'lr':
    SCH.update({f'clavicle_{s}': f'upperarm_{s}', f'upperarm_{s}': f'lowerarm_{s}', f'lowerarm_{s}': f'hand_{s}', f'hand_{s}': f'middle_01_{s}',
                f'thigh_{s}': f'calf_{s}', f'calf_{s}': f'foot_{s}', f'foot_{s}': f'ball_{s}', f'ball_{s}': f'ball_leaf_{s}'})
def sdir(n, M):  # dirección del hueso fuente con matrices de mundo M (dict nombre->Matrix)
    if n in SCH: return (M[SCH[n]].translation - M[n].translation).normalized()
    return (M[n].to_3x3() @ Vector((0, 1, 0))).normalized()
def s_world(mode):  # matrices de mundo de todos los huesos de la fuente, en reposo o en la pose actual
    if mode == 'rest': return {b.name: SMW @ b.matrix_local for b in SB}
    return {pb.name: SMW @ pb.matrix for pb in S.pose.bones}
MX = Matrix.Diagonal((-1, 1, 1, 1))
mir = lambda n: n[:-1] + ('r' if n[-1] == 'l' else 'l') if n[-2:] in ('_l', '_r') else n
def mirrored(M): return {n: MX @ M[mir(n)] @ MX for n in M}
SR = s_world('rest')
TB = arm.bones
T_rest = {n: TB[n].matrix_local.copy() for n in NAMES}
T_dir = {n: (TB[n].tail_local - TB[n].head_local).normalized() for n in NAMES}
hipS = SR['pelvis'].translation.z; hipT = T_rest['pelvis'].translation.z; K = hipT / hipS
print('hip src', round(hipS, 3), 'dst', round(hipT, 3))

def bake(name, parts, mirror=False, inplace=True):
    """parts: [(acción, f0, f1)] concatenadas. Devuelve número de fotogramas."""
    SRm = mirrored(SR) if mirror else SR
    align = {n: sdir(n, SRm).rotation_difference(T_dir[n]).to_matrix() for n in NAMES}  # fuente reposo -> destino reposo
    frames = []
    for an, f0, f1 in parts:
        ac = act(an); S.animation_data.action = ac
        if ac.slots: S.animation_data.action_slot = ac.slots[0]
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
            M = s_world('pose'); frames.append(mirrored(M) if mirror else M)
    p0 = frames[0]['pelvis'].translation.copy()
    pl = frames[-1]['pelvis'].translation.copy()
    A = bpy.data.actions.new(name); A.use_fake_user = True
    rig.animation_data_create(); rig.animation_data.action = A
    for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
    n = len(frames)
    prevq = {}
    for i, M in enumerate(frames):
        pose = {}
        for b in NAMES:
            R = M[b].to_3x3() @ SRm[b].to_3x3().inverted() @ align[b].inverted() @ T_rest[b].to_3x3()
            if b == 'pelvis':
                d = M['pelvis'].translation - SRm['pelvis'].translation
                if inplace:  # sin avance: quita la deriva horizontal lineal
                    u = i / max(1, n - 1); drift = (pl - p0) * u + (p0 - SRm['pelvis'].translation)
                    d = d - Vector((drift.x, drift.y, 0))
                head = T_rest['pelvis'].translation + d * K
            else:
                P = PARENT[b]
                head = (pose[P] @ T_rest[P].inverted() @ T_rest[b]).translation
            R = R.normalized()
            pose[b] = Matrix.LocRotScale(head, R.to_quaternion(), Vector((1, 1, 1)))
        for b in NAMES:
            P = PARENT[b]
            basis = (T_rest[b].inverted() @ pose[b]) if P is None else ((T_rest[P].inverted() @ T_rest[b]).inverted() @ pose[P].inverted() @ pose[b])
            pb = rig.pose.bones[b]
            q = basis.to_quaternion()
            if b in prevq and prevq[b].dot(q) < 0: q.negate()
            prevq[b] = q
            pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=i)
            if P is None: pb.location = basis.translation; pb.keyframe_insert('location', frame=i)
    print('ANIM', name, n, 'frames')
    return n

CLIPS = [
    ('idle', [('Idle_Loop', 0, 59)], False),
    ('walk', [('Walk_Loop', 0, 31)], False),
    ('jog', [('Jog_Fwd_Loop', 0, 21)], False),
    ('attack', [('Punch_Cross', 0, 23)], True),
    ('hit', [('Hit_Chest', 0, 8)], False),
    ('death', [('Death01', 0, 57)], False),
]
info = {}
for name, parts, m in CLIPS:
    info[name] = bake(name, parts, mirror=m, inplace=True)
# medir zancada del paseo y del trote en la fuente (para ajustar la velocidad de reproducción sin patinar)
def stride(an, f0, f1):
    ac = act(an); S.animation_data.action = ac
    if ac.slots: S.animation_data.action_slot = ac.slots[0]
    ys = []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f); bpy.context.view_layer.update()
        ys.append((SMW @ S.pose.bones['foot_l'].head).y)
    return (max(ys) - min(ys)) * K
print('STRIDE walk', round(stride('Walk_Loop', 0, 31), 3), 'jog', round(stride('Jog_Fwd_Loop', 0, 21), 3), 'fps', bpy.context.scene.render.fps)

bpy.data.objects.remove(S)
rig.animation_data.action = None
for pb in rig.pose.bones: pb.rotation_quaternion = Quaternion(); pb.location = (0, 0, 0)

if prev_dir:  # previas: varias poses renderizadas
    import os
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'CYCLES'
    if sc.render.engine == 'CYCLES': sc.cycles.samples = 8; sc.cycles.device = 'CPU'
    sc.render.resolution_x = 360; sc.render.resolution_y = 480
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.8, 0.8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.4
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = H * 1.35
    for name, frames, views in (('walk', (0, 8, 16, 24), ('side',)), ('attack', (0, 6, 10, 14, 20), ('q34',)), ('death', (20, 57), ('q34',)), ('jog', (5, 16), ('side',)), ('idle', (0,), ('q34',))):
        rig.animation_data.action = bpy.data.actions[name]
        if rig.animation_data.action.slots: rig.animation_data.action_slot = rig.animation_data.action.slots[0]
        for f in frames:
            sc.frame_set(f)
            for vn, d in [(v, {'side': Vector((1, 0, 0)), 'q34': Vector((0.7, -0.7, 0))}[v]) for v in views]:
                cam.location = Vector((0, 0, H * 0.5)) + d * H * 3
                cam.rotation_euler = (Vector((0, 0, H * 0.5)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
                sc.render.filepath = os.path.join(prev_dir, f'{name}_{f:02d}_{vn}.png'); bpy.ops.render.render(write_still=True)
    rig.animation_data.action = None

# --- exportar (solo las animaciones propias; las de la biblioteca fuente se descartan) ---
mine = {c[0] for c in CLIPS}
for ac in list(bpy.data.actions):
    if ac.name not in mine: bpy.data.actions.remove(ac)
for o in bpy.data.objects: o.select_set(o in (rig, low))
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP',
                          export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_skins=True,
                          export_all_influences=False, export_def_bones=False, export_optimize_animation_size=True, export_apply=False)
bpy.ops.wm.save_as_mainfile(filepath=a[5] if len(a) > 5 else '/tmp/croc_rig.blend')
print('EXPORTED', dst, info)
