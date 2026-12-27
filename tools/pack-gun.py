"""Shrink a rifle GLB for the web: geometry is kept exactly, textures are resized.
  python tools/pack-gun.py in.glb public/assets/guns/sniper_<id>.glb [colour px=2048] [normal px=1024] [rough/metal px=1024]
Needs Pillow."""
import io, json, struct, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
src, dst = sys.argv[1:3]; size = [int(x) for x in sys.argv[3:6]]; size += [2048, 1024, 1024][len(size):]
d = open(src, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); raw = d[28 + n:]
m = j['materials'][0]; pbr = m['pbrMetallicRoughness']; img = lambda t: j['textures'][t['index']]['source']
want = {}
for tex, px, q in ((pbr.get('baseColorTexture'), size[0], 88), (m.get('normalTexture'), size[1], 93), (pbr.get('metallicRoughnessTexture'), size[2], 88)):
    if tex: want[img(tex)] = (px, q)
swap = {i['bufferView']: want.get(k, (512, 85)) for k, i in enumerate(j['images'])}
out = bytearray()
for k, v in enumerate(j['bufferViews']):
    o = v.get('byteOffset', 0); b = raw[o:o + v['byteLength']]
    if k in swap:
        px, q = swap[k]; im = Image.open(io.BytesIO(b)).convert('RGB'); im.thumbnail((px, px), Image.LANCZOS)
        f = io.BytesIO(); im.save(f, 'JPEG', quality=q, subsampling=0, optimize=True); b = f.getvalue()
    out += b'\0' * (-len(out) % 4); v['byteOffset'] = len(out); v['byteLength'] = len(b); out += b
for i in j['images']: i['mimeType'] = 'image/jpeg'
out += b'\0' * (-len(out) % 4); j['buffers'] = [{'byteLength': len(out)}]
t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
open(dst, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(out)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(out), b'BIN\0') + out)
print(dst, (28 + len(t) + len(out)) // 1024, 'KB')
