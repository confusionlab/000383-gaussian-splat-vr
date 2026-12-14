"""Build the clothed dancer from the CC0 MakeHuman/Innerscene base.
Run with Blender --background --factory-startup --python scripts/prepare-ballerina.py.
See credits/BALLERINA.md for sources. All generated parts share one skinned mesh.
"""
import bpy
import bmesh
import math
import random
from pathlib import Path
from mathutils import Vector, Matrix
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT / 'assets/source/female-base.glb'))
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
body = max((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o:len(o.data.vertices))
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']

# Calibrate the imported A-pose to a straight T-pose, then bake it as the new
# bind pose. Keep skin weights; motion capture will be retargeted to this rig.
for side, sign in [('L',1),('R',-1)]:
    for name in ['upperarm01','lowerarm01','wrist']:
        b = rig.pose.bones[name+'.'+side]
        direction = Vector((sign,0,0))
        rotate = (b.tail-b.head).normalized().rotation_difference(direction)
        b.matrix = Matrix.Translation(b.head) @ rotate.to_matrix().to_4x4() @ Matrix.Translation(-b.head) @ b.matrix
        bpy.context.view_layer.update()
for obj in parts:
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        if mod.type == 'ARMATURE': bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
for obj in parts:
    mod = obj.modifiers.new('Ballet skeleton','ARMATURE');mod.object=rig

# Preserve the source's high-detail anatomical face and use its matching CC0
# skin texture. Export sampled linear colors, so every costume part can be
# merged into one material without losing skin or cloth color at runtime.
img = bpy.data.images.load(str(ROOT/'assets/source/young_lightskinned_female_diffuse.png'))
w,h=img.size
pixels=np.array(img.pixels[:],dtype=np.float32).reshape(h,w,4)
def linear(rgb):
    return tuple(v/12.92 if v<=0.04045 else ((v+.055)/1.055)**2.4 for v in rgb)

def colors(obj, fn):
    attr=obj.data.color_attributes.new(name='BallerinaColor',type='FLOAT_COLOR',domain='CORNER')
    for loop in obj.data.loops:
        p=obj.data.vertices[loop.vertex_index].co
        rgb=fn(p,loop.index)
        attr.data[loop.index].color=(*linear(rgb),1)
    obj.data.color_attributes.active_color=attr
    for poly in obj.data.polygons: poly.use_smooth=True

uv=body.data.uv_layers.active.data
rng=random.Random(383)
def skin(p,i):
    u,v=uv[i].uv
    px=pixels[min(h-1,int(v*h)),min(w-1,int(u*w)),:3]
    # Ballet tights cover both legs. The fitted bodice has a modest scoop
    # neckline, narrow shoulder straps and high-cut leg openings.
    x,y,z=p
    if z<.88:
        rgb=(.86,.75,.72)
        if z<.055 and y<-.035: rgb=(.77,.53,.51)
        if .072<z<.087: rgb=(.82,.58,.57)
        return rgb
    neckline=1.228+.026*min(abs(x)/.115,1)
    lower=.795+.10*min(abs(x)/.16,1)
    strap=(.075<abs(x)<.12 and 1.21<z<1.30)
    if (lower<z<neckline and abs(x)<.185) or strap:
        # Gentle woven variation remains attached to the fabric as it deforms.
        grain=.012*math.sin(x*1800)*math.sin(z*1900)
        return (.72+grain,.48+grain,.53+grain)
    return tuple(float(c) for c in px)
colors(body,skin)
# Mouth/eye socket interiors have their own UV islands in the MakeHuman map.
# A translucent particle surface otherwise reveals the red inner-mouth dots
# through the cheeks. They are internal anatomy, not the visible outer skin.
bm=bmesh.new();bm.from_mesh(body.data)
uv_layer=bm.loops.layers.uv.active
interior=[]
for face in bm.faces:
    u=sum(loop[uv_layer].uv.x for loop in face.loops)/len(face.loops)
    v=sum(loop[uv_layer].uv.y for loop in face.loops)/len(face.loops)
    if (u>.75 and v<.16) or (u<.16 and .51<v<.70):interior.append(face)
bmesh.ops.delete(bm,geom=interior,context='FACES_ONLY')
bm.to_mesh(body.data);bm.free();body.data.update()
for o in parts:
    if o==body:continue
    # The source includes the eyeball mesh. Keep its shape and paint small
    # dark irises on the forward-facing surface rather than featureless eyes.
    def eye(p,i):
        cx=.0285 if p.x>0 else -.0285
        radial=math.hypot((p.x-cx),p.z-1.490)
        if p.y<-.12 and radial<.0048:return (.08,.065,.045) if radial>.0022 else (.012,.012,.011)
        return (.86,.84,.80)
    colors(o,eye)

# Extract a close-fitting scalp from the detailed head and grow it slightly.
scalpverts=[];scalpfaces=[];lookup={}
for poly in body.data.polygons:
    coords=[body.data.vertices[i].co for i in poly.vertices]
    def is_scalp(p):
        cutoff=1.535 if p.y<-.045 else (1.50 if abs(p.x)>.05 else 1.485)
        return p.z>cutoff
    if not all(is_scalp(p) for p in coords):continue
    face=[]
    for idx in poly.vertices:
        if idx not in lookup:
            p=body.data.vertices[idx].co.copy()
            p+=body.data.vertices[idx].normal*.002
            lookup[idx]=len(scalpverts);scalpverts.append(p)
        face.append(lookup[idx])
    scalpfaces.append(face)

def part(name,verts,faces,bone,palette):
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
    obj=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(obj)
    obj.matrix_world=body.matrix_world.copy()
    obj.vertex_groups.new(name=bone).add(list(range(len(verts))),1,'REPLACE')
    mod=obj.modifiers.new('Ballet skeleton','ARMATURE');mod.object=rig
    colors(obj,palette)
    parts.append(obj)
    return obj
hair=lambda p,i:(.11+.018*math.sin(p.x*1600+p.z*250),.065,.043)
part('Swept hair',scalpverts,scalpfaces,'head',hair)
bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,location=(0,.058,1.568))
bun=bpy.context.object;bun.name='Ballet bun';bun.scale=(.044,.037,.043)
bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
# Convert geometry to body-local coordinates before joining.
for v in bun.data.vertices:v.co+=bun.location
bun.location=(0,0,0);bun.matrix_world=body.matrix_world.copy()
bun.vertex_groups.new(name='head').add(list(range(len(bun.data.vertices))),1,'REPLACE')
mod=bun.modifiers.new('Ballet skeleton','ARMATURE');mod.object=rig
colors(bun,hair);parts.append(bun)

# Three irregular tulle layers form a short classical tutu. Its skin weights
# follow the pelvis, with soft folds authored into the actual sampled surface.
for layer in range(3):
    verts=[];faces=[];rings=15;segments=160
    for j in range(rings):
        t=j/(rings-1)
        for i in range(segments):
            a=i/segments*math.tau
            fold=(.004+.012*t)*math.sin(a*27+layer*.8)+.003*t*math.sin(a*43)
            radius=.122+(.186-layer*.013)*t**.68+fold
            z=.932-.145*t**1.2-layer*.008+.009*t*math.sin(a*7+layer)
            verts.append((radius*math.cos(a),radius*.84*math.sin(a)+.005,z))
    for j in range(rings-1):
        for i in range(segments):
            a=j*segments+i;b=j*segments+(i+1)%segments
            faces.append((a,b,b+segments,a+segments))
    part('Tulle layer '+str(layer+1),verts,faces,'spine05',lambda p,i:(.91+.025*math.sin(p.z*250),.77,.79))

# Give every part one vertex-color material and a usable UV layer. One mesh,
# one skeleton, one GPU particle field: accessories participate in the same
# momentum and pointer simulation as the body.
mat=bpy.data.materials.new('Ballerina skin and costume');mat.use_nodes=True
nodes=mat.node_tree.nodes;principled=nodes.get('Principled BSDF')
vc=nodes.new('ShaderNodeVertexColor');vc.layer_name='BallerinaColor'
mat.node_tree.links.new(vc.outputs['Color'],principled.inputs['Base Color'])
principled.inputs['Roughness'].default_value=.65
for obj in parts:
    obj.data.materials.clear();obj.data.materials.append(mat)
    for poly in obj.data.polygons:poly.material_index=0
    if not obj.data.uv_layers:obj.data.uv_layers.new(name='UVMap')
bpy.ops.object.select_all(action='DESELECT')
for obj in parts:obj.select_set(True)
bpy.context.view_layer.objects.active=body
bpy.ops.object.join()
body.name='Ballerina';body.data.name='Ballerina surface'
# Imported armature has anatomical twist/face joints; only core joints receive
# motion capture, with the remaining joints inheriting their parent's motion.
# The source's root is a horizontal control behind the anatomical pelvis.
# Move its bind origin to the pelvis and use the next lumbar joint as Spine;
# retargeters need Hips -> Spine to describe an upward anatomical direction.
bpy.context.view_layer.objects.active=rig
bpy.ops.object.mode_set(mode='EDIT')
rig.data.edit_bones['root'].head=rig.data.edit_bones['spine05'].head.copy()
rig.data.edit_bones['root'].tail=rig.data.edit_bones['spine04'].head.copy()
bpy.ops.object.mode_set(mode='OBJECT')
names={'root':'Hips','spine04':'Spine','spine03':'Spine1','spine02':'Spine2','neck01':'Neck','head':'Head'}
for side,prefix in [('L','Left'),('R','Right')]:
    for source,target in [('clavicle','Shoulder'),('upperarm01','Arm'),('lowerarm01','ForeArm'),('wrist','Hand'),('upperleg01','UpLeg'),('lowerleg01','Leg'),('foot','Foot'),('toe2-1','ToeBase')]:
        names[source+'.'+side]=prefix+target
    names['metacarpal2.'+side]=prefix+'HandMiddle1'
for old,new in names.items():
    rig.data.bones[old].name='mixamorig'+new
    # Blender normally renames bound vertex groups automatically.
    if old in body.vertex_groups:body.vertex_groups[old].name='mixamorig'+new
# Explicit endpoint landmarks keep both CMU and SMPL retargeting independent
# of the source rig's facial and individual-toe joint naming conventions.
bpy.context.view_layer.objects.active=rig
bpy.ops.object.mode_set(mode='EDIT')
for name,parent,head,tail in [
    ('HeadTop_End','Head',(0,-.04,1.594),(0,-.04,1.61)),
    ('LeftToe_End','LeftToeBase',(.163,-.188,.013),(.163,-.198,.013)),
    ('RightToe_End','RightToeBase',(-.163,-.188,.013),(-.163,-.198,.013)),
]:
    bone=rig.data.edit_bones.new('mixamorig'+name)
    bone.parent=rig.data.edit_bones['mixamorig'+parent]
    bone.head=head;bone.tail=tail
bpy.ops.object.mode_set(mode='OBJECT')
body.parent=rig
rig.name='BallerinaRig'
bpy.ops.object.select_all(action='DESELECT');rig.select_set(True);body.select_set(True)
# Asset source remains local and editable; avoid shipping the naked base in
# public/. Only this completed clothed asset is served by the application.
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/ballerina.blend'))
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/ballerina.glb'),export_format='GLB',use_selection=True,export_animations=False,export_all_vertex_colors=True)
print('BALLERINA EXPORTED',len(body.data.vertices),'vertices',len(body.data.polygons),'faces')
