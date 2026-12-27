"""Put a new, unrigged character onto an existing character's skeleton and animations.
  python tools/reskin.py public/assets/ghillie.glb new_static.glb out.glb [colour px=2048] [normal px=1024] [roughness px=512]
The two bodies must be alike in size, facing and rough pose. The old skeleton is bent until the
old body lies on the new one, skin weights are copied across there, and that pose becomes the
new bind pose. Bones and clips are not touched. Needs numpy, scipy and Pillow."""
import io, json, struct, sys
import numpy as np
from PIL import Image
from scipy.optimize import least_squares
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
Image.MAX_IMAGE_PIXELS = None
CT = {5120: 'i1', 5121: 'u1', 5122: 'i2', 5123: 'u2', 5125: 'u4', 5126: 'f4'}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def load(p):
    d = open(p, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; return json.loads(d[20:20 + n]), d[28 + n:]
def acc(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = np.dtype(CT[a['componentType']]); c = NC[a['type']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0); s = v.get('byteStride') or t.itemsize * c
    x = np.lib.stride_tricks.as_strided(np.frombuffer(b, 'u1', offset=o)[:1], (a['count'], t.itemsize * c), (s, 1)) if s != t.itemsize * c else np.frombuffer(b, 'u1', a['count'] * s, o).reshape(a['count'], s)
    x = np.ascontiguousarray(x).view(t).reshape(a['count'], c)
    return x / np.iinfo(t).max if a.get('normalized') else x

oj, ob = load(sys.argv[1]); nj, nb = load(sys.argv[2]); px = [int(x) for x in sys.argv[4:7]]; px += [2048, 1024, 512][len(px):]
op = next(p for m in oj['meshes'] for p in m['primitives'] if 'JOINTS_0' in p['attributes']); np_ = nj['meshes'][0]['primitives'][0]
V, N, J, W = (acc(oj, ob, op['attributes'][k]).astype(float) for k in ('POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0')); J = J.astype(int); W /= W.sum(1, keepdims=True)
P, Q, UV = (acc(nj, nb, np_['attributes'][k]).astype(float) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')); F = acc(nj, nb, np_['indices']).reshape(-1, 3).astype(int)
skin = oj['skins'][0]; joints = skin['joints']; names = [oj['nodes'][n]['name'].split(':')[-1] for n in joints]; K = len(joints)
ibm = acc(oj, ob, skin['inverseBindMatrices']).astype(float).reshape(-1, 4, 4).transpose(0, 2, 1); G = np.linalg.inv(ibm)
par = [-1] * K
for n, nd in enumerate(oj['nodes']):
    for c in nd.get('children', []):
        if c in joints and n in joints: par[joints.index(c)] = joints.index(n)
order = sorted(range(K), key=lambda i: (lambda f: f(f, i))(lambda f, i: 0 if par[i] < 0 else 1 + f(f, par[i])))
L = [G[i] if par[i] < 0 else np.linalg.inv(G[par[i]]) @ G[i] for i in range(K)]
bend = [i for i in range(K) if names[i] in ('Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head') or any(names[i].endswith(s) for s in ('Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'))]

stiff = np.repeat([1.2 if names[i].endswith(('Arm', 'UpLeg', 'Leg')) else 5 for i in bend], 3) # arms and legs bend easily, the rest barely

def pose(x):
    r = Rotation.from_rotvec(x[3:].reshape(-1, 3)).as_matrix(); g = [None] * K
    for i in order:
        m = L[i].copy()
        if i in bend: m[:3, :3] = m[:3, :3] @ r[bend.index(i)]
        g[i] = m if par[i] < 0 else g[par[i]] @ m
        if par[i] < 0: g[i][:3, 3] += x[:3]
    return np.array(g)
def skinned(g, idx):
    M = np.einsum('nk,nkij->nij', W[idx], (g @ ibm)[J[idx]]); return np.einsum('nij,nj->ni', M[:, :3, :3], V[idx]) + M[:, :3, 3], np.einsum('nij,nj->ni', M[:, :3, :3], N[idx])

# --- bend the old body onto the new one
rng = np.random.default_rng(1); top = J[np.arange(len(V)), W.argmax(1)]; pick = []
for i in range(K):
    c = np.flatnonzero(top == i); pick.append(rng.choice(c, min(len(c), 130), replace=False)) # every limb counts equally
pick = np.concatenate(pick).astype(int); far = 6 * np.linalg.norm(V.max(0) - V.min(0)) / 100
def match(p, n, k=12): # nearest new point that faces the same way
    d, i = tree.query(p, k); s = d + (np.einsum('nkj,nj->nk', Q[i], n) < .3) * far * 4; b = s.argmin(1); r = np.arange(len(p)); return i[r, b], s[r, b]
tree = cKDTree(P); x = np.zeros(3 + 3 * len(bend))
q0 = skinned(pose(x), np.arange(len(V)))[0]; mid = lambda a: np.array([np.median(a[:, 0]), a[:, 1].min(), np.median(a[:, 2])]); x[:3] = mid(P) - mid(q0) # stand them in the same spot first
print('old body', q0.min(0).round(2), q0.max(0).round(2), 'new body', P.min(0).round(2), P.max(0).round(2), 'moved', x[:3].round(3), flush=True); stiff0 = stiff
for it in range(12):
    stiff = stiff0 * max(1, 12 * .5 ** it) # whole body first, then the limbs
    p, n = skinned(pose(x), pick); i, s = match(p, n); ok = s < far * (2 if it < 5 else 1); idx, tgt, nor = pick[ok], P[i[ok]], Q[i[ok]]
    def cost(y):
        q = skinned(pose(y), idx)[0] - tgt; return np.concatenate([np.einsum('ij,ij->i', q, nor) * 1.0, (q * .35).ravel(), y[3:] * stiff, y[:3]])
    x = least_squares(cost, x, loss='soft_l1', f_scale=.01, max_nfev=6).x
    print(f'fit {it}: median gap {np.median(s) * 100:.2f}% of a metre, matched {ok.mean():.0%}', flush=True)
g = pose(x); big = sorted(((np.degrees(np.linalg.norm(x[3 + 3 * k:6 + 3 * k])), names[i]) for k, i in enumerate(bend)), reverse=True)[:8]; print('bent most:', ', '.join(f'{n} {a:.0f}°' for a, n in big))

# --- copy the weights, then even them out along the new surface
U, inv = np.unique(np.round(P, 6), axis=0, return_inverse=True); inv = inv.ravel(); UN = np.zeros_like(U); np.add.at(UN, inv, Q); UN /= np.linalg.norm(UN, axis=1, keepdims=True) + 1e-9
p, n = skinned(g, np.arange(len(V))); d, i = cKDTree(p).query(U, 40); face = np.einsum('nkj,nj->nk', n[i], UN)
full = np.zeros((len(V), K)); np.add.at(full, (np.arange(len(V))[:, None], J), W)
s = d + (face < .2) * far; o = np.argsort(s, 1)[:, :8]; s = np.take_along_axis(s, o, 1); i = np.take_along_axis(i, o, 1)
w = 1 / (s ** 2 + 1e-6); w /= w.sum(1, keepdims=True); T = np.einsum('nk,nkj->nj', w, full[i]); gap = s[:, 0]
E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); E = inv[E]; E = np.concatenate([E, E[:, ::-1]]); A = coo_matrix((np.ones(len(E)), (E[:, 0], E[:, 1])), (len(U),) * 2).tocsr(); A.data[:] = 1; A = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
trust = np.clip(1 - (gap - .025) / .035, 0, 1)[:, None]; T0 = T.copy() # where nothing lay close, let the neighbours decide
for _ in range(60): T = trust * T0 + (1 - trust) * (A @ T)
for _ in range(3): T = .5 * T + .5 * (A @ T)
print(f'copied weights: {np.mean(gap < .025):.0%} of points had a close match, worst gap {gap.max() * 100:.1f} cm')
# loose cloth moves with whatever it covers, so a sleeve can't poke through a poncho
ut = cKDTree(U); d, i = ut.query(U, 160, distance_upper_bound=.09); miss = i >= len(U); i[miss] = 0
v = U[i] - U[:, None]; down = -np.einsum('nkj,nj->nk', v, UN); side = np.linalg.norm(v + down[..., None] * UN[:, None], axis=2); same = np.einsum('nkj,nj->nk', UN[i], UN)
under = ~miss & (down > .012) & (side < .03) & (same > .5); cover = under.sum(1) >= 2; w = under / np.maximum(d, 1e-3) ** 2; w[miss] = 0
C = T.copy(); C[cover] = .3 * T[cover] + .7 * np.einsum('nk,nkj->nj', w[cover] / w[cover].sum(1, keepdims=True), T[i[cover]])
amt = cover.astype(float)[:, None]
for _ in range(8): amt = .5 * amt + .5 * (A @ amt); C = .5 * C + .5 * (A @ C)
T = amt * C + (1 - amt) * T
ct = np.flatnonzero(cover); dd, k = cKDTree(U[ct]).query(U, 8); k = ct[k]; back = (np.einsum('nkj,nj->nk', UN[k], UN) < -.3) & (dd < .025); lining = back.any(1) & ~cover # the cloth's inner side goes with its outer side
w = back / np.maximum(dd, 1e-3); T[lining] = np.einsum('nk,nkj->nj', w[lining] / w[lining].sum(1, keepdims=True), T[k[lining]])
for _ in range(2): T = .5 * T + .5 * (A @ T)
print(f'loose cloth: {cover.mean():.0%} of points cover something')
jj = np.argsort(-T, 1)[:, :4]; ww = np.take_along_axis(T, jj, 1); ww[ww < .01] = 0; ww /= ww.sum(1, keepdims=True); jj[ww == 0] = 0

# --- write: old file's nodes and clips, new body, new bind pose, smaller pictures
views, accs, out = [], [], bytearray()
def put(b, **k):
    out.extend(b'\0' * (-len(out) % 4)); views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(b), **k}); out.extend(b); return len(views) - 1
def add(a, ct, ty, mm=False, **k):
    a = np.ascontiguousarray(a, CT[ct]); r = {'bufferView': put(a.tobytes(), **k), 'componentType': ct, 'count': len(a), 'type': ty}
    if mm: r['min'], r['max'] = a.reshape(len(a), -1).min(0).tolist(), a.reshape(len(a), -1).max(0).tolist()
    accs.append(r); return len(accs) - 1
for an in oj['animations']:
    seen = {}
    for sm in an['samplers']:
        for k in ('input', 'output'):
            q = sm[k]
            if q not in seen: a = oj['accessors'][q]; seen[q] = add(acc(oj, ob, q).astype('f4'), 5126, a['type'], k == 'input')
            sm[k] = seen[q]
skin['inverseBindMatrices'] = add(np.linalg.inv(g).transpose(0, 2, 1).reshape(-1, 16), 5126, 'MAT4')
at = {'POSITION': add(P, 5126, 'VEC3', True, target=34962), 'NORMAL': add(Q, 5126, 'VEC3', target=34962), 'TEXCOORD_0': add(UV, 5126, 'VEC2', target=34962),
      'JOINTS_0': add(jj[inv], 5121, 'VEC4', target=34962), 'WEIGHTS_0': add(ww[inv], 5126, 'VEC4', target=34962)}
prim = {'attributes': at, 'indices': add(F.ravel(), 5123 if len(P) < 65535 else 5125, 'SCALAR', target=34963), 'material': 0}
nm = nj['materials'][0]; pb = nm['pbrMetallicRoughness']; imgs = []
def tex(t, size, q):
    im = nj['images'][nj['textures'][t['index']]['source']]; v = nj['bufferViews'][im['bufferView']]; o = v.get('byteOffset', 0); im = Image.open(io.BytesIO(nb[o:o + v['byteLength']])).convert('RGB'); im.thumbnail((size, size), Image.LANCZOS)
    f = io.BytesIO(); im.save(f, 'JPEG', quality=q, subsampling=0, optimize=True); imgs.append({'bufferView': put(f.getvalue()), 'mimeType': 'image/jpeg'}); return {'index': len(imgs) - 1}
mat = {'name': 'Body', 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': tex(pb['baseColorTexture'], px[0], 88), 'metallicFactor': 1, 'roughnessFactor': 1}}
if 'metallicRoughnessTexture' in pb: mat['pbrMetallicRoughness']['metallicRoughnessTexture'] = tex(pb['metallicRoughnessTexture'], px[2], 88)
else: mat['pbrMetallicRoughness'].update(metallicFactor=0, roughnessFactor=.9)
if 'normalTexture' in nm: mat['normalTexture'] = tex(nm['normalTexture'], px[1], 92)
body = next(nd for nd in oj['nodes'] if 'skin' in nd); oj['meshes'] = [{'name': 'Body', 'primitives': [prim]}]; body['mesh'] = 0
for k in ('extensionsUsed', 'extensionsRequired'): oj.pop(k, None)
oj.update(materials=[mat], images=imgs, textures=[{'sampler': 0, 'source': k} for k in range(len(imgs))], samplers=[{'magFilter': 9729, 'minFilter': 9987}], accessors=accs, bufferViews=views)
out += b'\0' * (-len(out) % 4); oj['buffers'] = [{'byteLength': len(out)}]; t = json.dumps(oj, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
open(sys.argv[3], 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(out)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(out), b'BIN\0') + out); print(sys.argv[3], (28 + len(t) + len(out)) // 1024, 'KB')
