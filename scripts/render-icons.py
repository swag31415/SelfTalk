"""Render approved Telegraph Hill artwork; run from repo root with Pillow/CairoSVG.
Source: Front Desk selftalk-ui/assets/bird2.py (unchanged). Only icon framing
changes: the complete existing bird and text bars fit the 80% safe circle.
"""
import sys
from pathlib import Path
import cairosvg
from PIL import Image
from io import BytesIO

sys.path.insert(0, 'assets/telegraph')
from bird2 import conure, svg

APR = '#EBA36A'
TERRA = '#C8704A'
CARD = '#F0EEE7'
# Same bird, open beak, no tail/feet, colors and keyline as approved logo.py.
foreground = f'''<rect x="610" y="330" width="220" height="76" fill="{CARD}"/>
<rect x="658" y="428" width="172" height="62" fill="{CARD}"/>
<g transform="translate(40,100) scale(2.6)">{conure(cid='i', tail=False, feet_on=False, open_beak=True, kw=3.6)}</g>'''
background = f'<rect width="1024" height="1024" fill="{APR}"/><rect y="828" width="1024" height="196" fill="{TERRA}"/>'
art = svg(background + foreground, 1024, 1024, '0 0 1024 1024')
Path('assets/telegraph/home-icon.svg').write_text(art)
# Check every foreground pixel, including antialiased edges, against the safe circle.
fg = Image.open(BytesIO(cairosvg.svg2png(bytestring=svg(foreground, 1024, 1024, '0 0 1024 1024').encode()))).convert('RGBA')
radius = max(((x + .5 - 512)**2 + (y + .5 - 512)**2)**.5 for y in range(1024) for x in range(1024) if fg.getpixel((x,y))[3])
assert radius < 409.6, radius
for name, size in [('parrot-home-v2-192',192), ('parrot-home-v2-512',512), ('parrot-home-v2-maskable-512',512), ('parrot-home-v2-apple-180',180), ('parrot-home-v2-favicon-32',32)]:
    png = cairosvg.svg2png(bytestring=art.encode(), output_width=size, output_height=size)
    image = Image.open(BytesIO(png)).convert('RGB')
    image.save(f'public/telegraph/{name}.png')
print(f'Rendered 5 opaque PNGs; foreground radius {radius:.2f}/409.60 (80% safe circle).')
