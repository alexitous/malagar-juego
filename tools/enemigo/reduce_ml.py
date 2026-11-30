"""1b: reduce la malla de vóxeles con pymeshlab (colapso cuadrático con control de calidad: triángulos bien formados).
Uso: python reduce_ml.py voxel.ply low.ply triangulos"""
import sys, pymeshlab
src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
ms = pymeshlab.MeshSet(); ms.load_new_mesh(src)
print('in', ms.current_mesh().face_number())
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=n * 4, qualitythr=0.5, preservenormal=True, preservetopology=True, optimalplacement=True, planarquadric=True)
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=n, qualitythr=0.6, preservenormal=True, preservetopology=True, optimalplacement=True, planarquadric=True)
ms.meshing_remove_unreferenced_vertices()
print('out', ms.current_mesh().face_number(), 'verts', ms.current_mesh().vertex_number())
ms.save_current_mesh(dst, save_vertex_normal=False, save_vertex_color=False, binary=True)
