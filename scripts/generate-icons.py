"""Reproducible, antialiased PNG clock icons. Uses only Python's standard library."""
from pathlib import Path
import math
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent / 'public' / 'icons'
BG, FG = (116, 142, 99), (247, 247, 242)

def segment_distance(x, y, ax, ay, bx, by):
    t = max(0, min(1, ((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)))
    return math.hypot(x-(ax+t*(bx-ax)), y-(ay+t*(by-ay)))

def draw(size, name):
    rows = []
    # Four samples per pixel; all shapes share the SVG's 512-unit coordinate space.
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            coverage = 0
            for dx, dy in ((.25,.25),(.75,.25),(.25,.75),(.75,.75)):
                x, y = (px+dx)*512/size, (py+dy)*512/size
                d = math.hypot(x-256,y-256)
                if abs(d-145) <= 9 or d < 12 or segment_distance(x,y,256,151,256,256) <= 9 or segment_distance(x,y,256,256,326,299) <= 9:
                    coverage += 1
            row.extend(round(BG[c]+(FG[c]-BG[c])*coverage/4) for c in range(3))
        rows.append(bytes(row))
    def chunk(kind, data):
        return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data)&0xffffffff)
    result = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b'')
    (ROOT/name).write_bytes(result)
    print(name, size, 'px')

for size, name in [(180,'apple-touch-icon.png'),(192,'icon-192.png'),(512,'icon-512.png')]:
    draw(size, name)
