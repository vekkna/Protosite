# Shrink a printed rulebook PDF: each picture is scaled to at most DPI at its printed size and stored as JPEG (4:4:4
# chroma, so coloured text stays sharp), keeping any transparency as a mask.
#   python tools/rulebook/shrink-pdf.py <raw.pdf> <out.pdf> [dpi=300] [quality=88]
import sys, io, zlib, os, pypdf
from PIL import Image
from pypdf.generic import ContentStream, NameObject, NumberObject, StreamObject
src, out = sys.argv[1], sys.argv[2]
DPI = float(sys.argv[3]) if len(sys.argv) > 3 else 300
Q = int(sys.argv[4]) if len(sys.argv) > 4 else 88
w = pypdf.PdfWriter(clone_from=src)
def mul(a, b):
    return [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]]
widest = {}   # image object id -> largest printed width in points
def walk(cs, res, ctm):
    stack = []; xo = res.get('/XObject', {}) if res else {}
    for ops, op in cs.operations:
        if op == b'q': stack.append(ctm)
        elif op == b'Q': ctm = stack.pop()
        elif op == b'cm': ctm = mul([float(x) for x in ops], ctm)
        elif op == b'Do':
            ref = xo.raw_get(ops[0]); o = ref.get_object()
            if o['/Subtype'] == '/Image':
                key = ref.idnum; widest[key] = (max(widest.get(key, (0,))[0], (ctm[0]**2 + ctm[1]**2) ** .5), o)
            elif o['/Subtype'] == '/Form':
                walk(ContentStream(o, w), o.get('/Resources'), mul([float(x) for x in o.get('/Matrix', [1,0,0,1,0,0])], ctm))
for p in w.pages: walk(ContentStream(p.get_contents(), w), p['/Resources'], [1,0,0,1,0,0])
before = after = 0
for key, (wpt, o) in widest.items():
    im = o.decode_as_image()
    W = o['/Width']; target = round(wpt / 72 * DPI)
    if target < W: im = im.resize((target, round(im.height * target / W)), Image.LANCZOS)
    before += len(o._data) + (len(o['/SMask'].get_object()._data) if '/SMask' in o else 0)
    buf = io.BytesIO(); im.convert('RGB').save(buf, 'JPEG', quality=Q, subsampling=0, optimize=True, progressive=False)
    o._data = buf.getvalue()
    o[NameObject('/Filter')] = NameObject('/DCTDecode')
    for k in ('/DecodeParms', '/Decode'): o.pop(k, None)
    o[NameObject('/Width')] = NumberObject(im.width); o[NameObject('/Height')] = NumberObject(im.height)
    o[NameObject('/BitsPerComponent')] = NumberObject(8)
    if '/SMask' in o and im.mode == 'RGBA':
        m = o['/SMask'].get_object()
        m._data = zlib.compress(im.getchannel('A').tobytes(), 9)
        m[NameObject('/Filter')] = NameObject('/FlateDecode'); m.pop('/DecodeParms', None)
        m[NameObject('/Width')] = NumberObject(im.width); m[NameObject('/Height')] = NumberObject(im.height)
    after += len(o._data) + (len(o['/SMask'].get_object()._data) if '/SMask' in o else 0)
w.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
for p in w.pages: p.compress_content_streams()
with open(out, 'wb') as f: w.write(f)
print(f'{len(widest)} images {before/1e6:.1f} MB -> {after/1e6:.2f} MB; file {os.path.getsize(out)/1e6:.2f} MB')
