"""Run with Blender 5 in background mode. Requires gltfpack 0.25 on PATH.

    blender -b -t 4 --python-exit-code 1 -P apps/game/art/export-shop.py

The source scenes contain a shared service bay and a different parented
product in each scene. Keep them separate so the bay only downloads once.
"""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

art = Path(__file__).resolve().parent
output = art.parent / 'public' / 'shop'


def export(name, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.convert(target='MESH', keep_original=True)
    with TemporaryDirectory() as tmp:
        raw = str(Path(tmp) / 'raw.glb')
        bpy.ops.export_scene.gltf(
            filepath=raw, use_selection=True, use_active_scene=True,
            export_animations=False, export_texcoords=False, export_tangents=False,
            export_cameras=False, export_lights=False,
        )
        # Collapse sub-pixel bevels on the hundreds of individual crates and crops.
        simplify = ['-si', '0.32', '-sp', '-se', '0.001'] if name in {'farm', 'warehouse'} else []
        subprocess.run(['gltfpack', '-i', raw, '-o', str(output / f'{name}.glb'),
                        '-cc', '-mm', '-vp', '16', *simplify], check=True)
    bpy.ops.object.delete()


for source in ['equipment-shop.blend', 'crop-shop.blend']:
    bpy.ops.wm.open_mainfile(filepath=str(art / source))
    for scene in bpy.data.scenes:
        bpy.context.window.scene = scene
        bpy.context.view_layer.update()
        key = Path(scene.render.filepath).stem
        visible = [o for o in scene.objects if not o.hide_render and o.type in {'MESH', 'CURVE', 'FONT'}]
        if key == 'a84':
            export('garage', [o for o in visible if not o.parent])
        product = [o for o in visible if o.parent]
        # Replace the miniature's display base with the meadow at grass level.
        if key in {'field', 'expand', 'farm', 'silo', 'greenhouse', 'warehouse'}:
            base = [o for o in product if o.dimensions.x > 3 and o.dimensions.y > 3
                    and o.active_material.name.startswith(('674731', '88ac38'))]
            height = max((o.matrix_world @ Vector(p)).z for o in base for p in o.bound_box)
            product = [o for o in product if o not in base]
            for root in scene.objects:
                if root.type == 'EMPTY' and not root.parent:
                    root.location.z -= height - 0.01
        export(key, product)
