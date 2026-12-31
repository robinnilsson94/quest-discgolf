"""Bygger lövkartan och barrträden för den stora banan av puttspelets filer (CC0-underlag, se docs/licenses/world.md).

python3 tools/conifers.py <quest-vr/public> <quest-discgolf/public>
Lövkartan är data: r ljushet, g nyans, b kvist, a täckning. Översta fjärdedelen är lövträden, resten barrträden.
"""
import json
import struct
import sys

import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
old = np.asarray(Image.open(f'{src}/textures/autumn-leaves.webp').convert('RGBA'))
color = np.asarray(Image.open(f'{src}/textures/world-foliage.webp').convert('RGBA')).astype(float) / 255
color = color[:1536]
r, g, b, a = (color[..., i] for i in range(4))
luma = 0.3 * r + 0.6 * g + 0.1 * b
twig = np.clip((r - g + 0.02) * 14, 0, 1)
top = np.percentile(luma[(a > 0.5) & (twig < 0.5)], 97)
hue = np.clip(0.5 + (r / (g + 1e-3) - 0.86) * 1.6 + (luma / top - 0.6) * 0.35, 0, 1)
data = np.stack([np.clip(luma / top, 0, 1) ** 1.3, hue, twig, a], -1)
Image.fromarray(np.concatenate([old, (data * 255).round().astype(np.uint8)])).save(f'{out}/textures/leaves.webp', quality=86, alpha_quality=90, exact=True, method=6)

raw = open(f'{src}/models/world-trees.glb', 'rb').read()
n = struct.unpack('<I', raw[12:16])[0]
doc, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
keep = [x for x in doc['nodes'] if 'mesh' in x and x['name'].startswith(('spruce', 'pine'))]
new = {'asset': doc['asset'], 'scene': 0, 'scenes': [{'nodes': list(range(len(keep)))}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': []}
data = b''


def accessor(i):
    global data
    a = dict(doc['accessors'][i])
    view = doc['bufferViews'][a['bufferView']]
    size = {5120: 1, 5121: 1, 5123: 2, 5125: 4, 5126: 4}[a['componentType']] * {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    stride = view.get('byteStride', size)
    start = view.get('byteOffset', 0) + a.pop('byteOffset', 0)
    piece = blob[start:start + stride * a['count']]
    v = {k: view[k] for k in ('byteStride', 'target') if k in view}
    new['bufferViews'].append({**v, 'buffer': 0, 'byteOffset': len(data), 'byteLength': len(piece)})
    data += piece + b'\0' * (-len(piece) % 4)
    new['accessors'].append({**a, 'bufferView': len(new['bufferViews']) - 1})
    return len(new['accessors']) - 1


for k, node in enumerate(keep):
    p = doc['meshes'][node['mesh']]['primitives'][0]
    new['meshes'].append({'primitives': [{'attributes': {q: accessor(i) for q, i in p['attributes'].items()}, 'indices': accessor(p['indices'])}]})
    new['nodes'].append({'name': node['name'], 'mesh': k})
new['buffers'] = [{'byteLength': len(data)}]
text = json.dumps(new, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
with open(f'{out}/models/conifers.glb', 'wb') as f:
    f.write(struct.pack('<4sIII4s', b'glTF', 2, 28 + len(text) + len(data), len(text), b'JSON') + text + struct.pack('<I4s', len(data), b'BIN\0') + data)
