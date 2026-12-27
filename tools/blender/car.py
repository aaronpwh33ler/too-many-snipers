"""Slim a scanned car down for the web and weather its paint to suit the painted props.
  python tools/blender/car.py in.glb public/assets/props/car.glb [near tris=6500] [far tris=700] [texture px=1024]
Writes meshes 'near' and 'far' sharing one sheet; its alpha says where paint colour goes (1) or not (.5).
Needs bpy, numpy, Pillow."""
import bpy, io, json, struct, sys, os, tempfile
import numpy as np
from PIL import Image, ImageFilter
from mathutils.bvhtree import BVHTree
src, dst = sys.argv[1:3]; near, far, px = [int(x) for x in sys.argv[3:6]] + [6500, 700, 1024][len(sys.argv[3:6]):]
rng = np.random.default_rng(4)
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
ob = next(o for o in bpy.data.objects if o.type == 'MESH'); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

d = open(src, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); raw = d[28 + n:]
def pic(tex, mode='RGB'):
    v = j['bufferViews'][j['images'][j['textures'][tex['index']]['source']]['bufferView']]; o = v.get('byteOffset', 0); return Image.open(io.BytesIO(raw[o:o + v['byteLength']])).convert(mode).resize((px, px), Image.LANCZOS)
m = j['materials'][0]; col = np.asarray(pic(m['pbrMetallicRoughness']['baseColorTexture']), float) / 255; mr = np.asarray(pic(m['pbrMetallicRoughness']['metallicRoughnessTexture']), float) / 255

# --- where each texel sits on the car, so dirt can settle where dirt does
me = ob.data; me.calc_loop_triangles(); uv = np.empty(len(me.loops) * 2); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); tl = np.array([t.loops for t in me.loop_triangles]); tv = np.array([t.vertices for t in me.loop_triangles]); tn = np.array([t.normal for t in me.loop_triangles])
hi = co[:, 2].max(); lo = co[:, 2].min(); L = co[:, 0].max() - co[:, 0].min(); pos = np.full((px, px, 3), np.nan); nor = np.zeros((px, px, 3))
for t in range(len(tl)):
    a, b, c = uv[tl[t]] * px; a, b, c = [np.array([q[0], px - q[1]]) for q in (a, b, c)]
    x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1; x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, px), min(y1, px); D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if x1 <= x0 or y1 <= y0 or abs(D) < 1e-9: continue
    X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); u = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / D; v = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / D
    ok = (u >= -.08) & (v >= -.08) & (u + v <= 1.08); w = np.stack([1 - u - v, u, v], -1); pos[y0:y1, x0:x1][ok] = (w @ co[tv[t]])[ok]; nor[y0:y1, x0:x1][ok] = tn[t]
used = ~np.isnan(pos[..., 0]); h = np.where(used, (pos[..., 2] - lo) / (hi - lo), .5)

# --- soft contact shade: short rays at a coarse grid, blurred
tree = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(p) for p in tv]); ao = np.ones((px, px)); st = max(1, px // 256)
rays = rng.normal(size=(20, 3)); rays /= np.linalg.norm(rays, axis=1, keepdims=True)
for y in range(0, px, st):
    for x in range(0, px, st):
        if not used[y, x]: continue
        nn = nor[y, x]; p = pos[y, x] + nn * .006; hits = [tree.ray_cast(p, r if r @ nn > 0 else -r, .22)[0] is not None for r in rays]; ao[y:y + st, x:x + st] = 1 - np.mean(hits)
blur = lambda a, r: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype('u1')).filter(ImageFilter.GaussianBlur(r)), float) / 255
ao = blur(ao, px / 400)
# --- brushy noise in the car's own space
def noise(p, s, seed):
    r = np.random.default_rng(seed); g = r.random((32, 32, 32)); q = np.nan_to_num(p) * s + 100; i = np.floor(q).astype(int); f = q - i; f = f * f * (3 - 2 * f); o = 0
    for k in range(8):
        a = np.array([k & 1, k >> 1 & 1, k >> 2 & 1]); o = o + np.prod(np.where(a, f, 1 - f), -1) * g[tuple(((i + a) % 32).transpose(2, 0, 1))]
    return o
N = .5 * noise(pos, 9, 1) + .3 * noise(pos, 24, 2) + .2 * noise(pos, 60, 3); sweep = noise(pos * np.array([1, 1, .25]), 40, 5)
lum = col.mean(-1); sat = col.max(-1) - col.min(-1); ss = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
paint = ss(lum, .66, .77) * (1 - ss(sat, .12, .25))
c = col.copy(); up = np.clip(nor[..., 2], 0, 1)
c *= (.94 + .16 * (N[..., None] - .5) + .1 * (sweep[..., None] - .5))                                   # brushwork
c *= (.8 + .28 * h)[..., None]                                                                          # painted light from above
c *= (.38 + .62 * ao ** 1.2)[..., None]
def lay(rgb, k): global c; c = c * (1 - k[..., None]) + np.array(rgb) * k[..., None] * (.75 + .5 * N[..., None])
lay([.46, .38, .26], np.clip(ss(.42 - h, 0, .36) * (.35 + .9 * N) + .28 * up * ss(N, .5, .75), 0, .8))   # road dust, low down and on flat tops
rust = ss(N + .35 * ss(.5 - h, 0, .4) + .22 * (1 - ao), .84, .93) * paint; lay([.36, .17, .08], rust * .9)
im = np.asarray(Image.fromarray((np.clip(col.mean(-1), 0, 1) * 255).astype('u1')).filter(ImageFilter.GaussianBlur(px / 340)), float) / 255; edge = np.clip(col.mean(-1) - im, 0, .2) * 2.2; c += edge[..., None] * .5
keep = paint * (1 - rust); alpha = .5 + .5 * keep
fill = np.asarray(Image.fromarray((np.clip(c, 0, 1) * 255).astype('u1')).filter(ImageFilter.GaussianBlur(3)), float) / 255; c = np.where(used[..., None], c, fill)
sheet = Image.fromarray((np.clip(np.dstack([c, alpha]), 0, 1) * 255).astype('u1'), 'RGBA'); rough = np.clip(mr[..., 1] * .75 + .18 + .35 * rust + .3 * ss(.4 - h, 0, .3), .16, 1); metal = mr[..., 2] * (1 - rust) * (1 - paint) * .9
orm = Image.fromarray((np.dstack([np.ones_like(rough), rough, metal]) * 255).astype('u1'))

def slim(tris, name):
    o = ob.copy(); o.data = ob.data.copy(); o.name = o.data.name = name; bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o
    w = o.modifiers.new('w', 'WELD'); w.merge_threshold = 1e-4
    q = o.modifiers.new('d', 'DECIMATE'); q.ratio = tris / len(ob.data.loop_triangles); q.use_symmetry = False
    for k in ('w', 'd'): bpy.ops.object.modifier_apply(modifier=k)
    o.data.calc_loop_triangles(); print(name, len(o.data.loop_triangles), 'triangles'); return o
objs = [slim(near, 'near'), slim(far, 'far')]
views, accs, out = [], [], bytearray()
def put(b, **k):
    out.extend(b'\0' * (-len(out) % 4)); views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(b), **k}); out.extend(b); return len(views) - 1
def add(a, ct, ty, tgt):
    a = np.ascontiguousarray(a, {5126: 'f4', 5123: 'u2'}[ct]); r = {'bufferView': put(a.tobytes(), target=tgt), 'componentType': ct, 'count': len(a), 'type': ty}
    if ty == 'VEC3': r['min'], r['max'] = a.min(0).tolist(), a.max(0).tolist()
    accs.append(r); return len(accs) - 1
meshes = []
for o in objs:
    e = o.data; k = len(e.loops); U = np.empty(k * 2); e.uv_layers.active.data.foreach_get('uv', U); U = U.reshape(-1, 2); vi = np.empty(k, int); e.loops.foreach_get('vertex_index', vi)
    C = np.empty(len(e.vertices) * 3); e.vertices.foreach_get('co', C); C = C.reshape(-1, 3)[vi]; Nn = np.array([x.vector for x in e.corner_normals]); T = np.array([t.loops for t in e.loop_triangles])
    P = np.stack([C[:, 0], C[:, 2] - lo, -C[:, 1]], 1); Q = np.stack([Nn[:, 0], Nn[:, 2], -Nn[:, 1]], 1); key = np.round(np.hstack([P, Q * .5, U]), 3); _, f, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    meshes.append({'name': o.name, 'primitives': [{'attributes': {'POSITION': add(P[f], 5126, 'VEC3', 34962), 'NORMAL': add(Q[f], 5126, 'VEC3', 34962), 'TEXCOORD_0': add(np.stack([U[f, 0], 1 - U[f, 1]], 1), 5126, 'VEC2', 34962)}, 'indices': add(inv.ravel()[T].ravel(), 5123, 'SCALAR', 34963), 'material': 0}]})
f = io.BytesIO(); sheet.save(f, 'WEBP', quality=86, alpha_quality=90, exact=True); a = put(f.getvalue()); f = io.BytesIO(); orm.resize((px // 2, px // 2)).save(f, 'JPEG', quality=86); b = put(f.getvalue())
out += b'\0' * (-len(out) % 4)
g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': [{'name': x['name'], 'mesh': i} for i, x in enumerate(meshes)], 'meshes': meshes, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(out)}],
     'extensionsUsed': ['EXT_texture_webp'], 'images': [{'bufferView': a, 'mimeType': 'image/webp'}, {'bufferView': b, 'mimeType': 'image/jpeg'}], 'textures': [{'extensions': {'EXT_texture_webp': {'source': 0}}}, {'source': 1}],
     'materials': [{'name': 'car', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 1}, 'metallicFactor': 1, 'roughnessFactor': 1}}]}
t = json.dumps(g, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
open(dst, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(out)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(out), b'BIN\0') + out); print(dst, os.path.getsize(dst) // 1024, 'KB')
sheet.convert('RGB').save(os.path.join(tempfile.gettempdir(), 'car-sheet.png'))
