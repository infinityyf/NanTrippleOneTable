"""Read only the small, fixed candidate vocabulary. Never extract archive paths."""
import hashlib
import pathlib
import re
import sys
import zipfile

source, digest, out = sys.argv[1:]
dest = pathlib.Path(out)
if hashlib.file_digest(open(source, 'rb'), 'sha256').hexdigest() != digest:
    raise ValueError('artifact digest mismatch')
with zipfile.ZipFile(source) as z:
    if len(z.infolist()) > 2050 or sum(e.file_size for e in z.infolist()) > 259 * 1024**2:
        raise ValueError('bad candidate budget')
    (dest / 'resources').mkdir()
    for e in z.infolist():
        if not re.fullmatch(r'(?:candidate|release)\.json|resources/[a-f0-9]{64}\.[a-z0-9]{2,5}', e.filename):
            raise ValueError('unexpected file')
        if e.file_size > (16 if e.filename.startswith('resources/') else 2) * 1024**2:
            raise ValueError('bad file size')
        with (dest / e.filename).open('xb') as f:
            f.write(z.read(e))
