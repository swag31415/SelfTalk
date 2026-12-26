"""Original SelfTalk conure: 3/4 profile facing right, cut-paper geometry (flat shapes, one shade, a dark keyline).
Built from simple forms so it echoes the app's 'world of rectangles': the wing ends in stacked rounded bars."""
def P(pts): return "M"+" L".join(f"{x:.1f} {y:.1f}" for x,y in pts)
KEY="#2B3A1F"
def conure(head="#D4505C", body="#8DB24A", shade="#5F8A36", belly="#B5CC6A", beak="#F1E3C8", beak2="#E0C79C",
           ring="#F4F0E6", feet="#B08F86", cid="c", tail=True, feet_on=True, open_beak=False, simple=False, kw=3.2):
    o=[]; S=f'stroke="{KEY}" stroke-width="{kw}" stroke-linejoin="round" stroke-linecap="round"'
    if tail:
        o.append(f'<path d="M92 236 L118 240 C108 300 96 350 84 392 L76 384 L66 390 C72 340 82 286 92 236 Z" fill="{shade}" {S}/>')
        if not simple: o.append(f'<path d="M100 250 L76 386" stroke="{KEY}" stroke-width="1.6" opacity=".55"/>')
    # body: leaning teardrop
    body_d="M86 108 C112 98 146 104 154 140 C162 176 152 222 128 254 C114 270 90 268 80 250 C66 222 64 168 70 136 C73 122 78 112 86 108 Z"
    o.append(f'<path d="{body_d}" fill="{body}" {S}/>')
    o.append(f'<path d="M118 132 C140 142 148 180 140 214 C134 238 122 252 110 256 C126 226 130 178 118 132 Z" fill="{belly}"/>')
    # wing: one big shape, a red shoulder patch, and the primaries as stacked rounded bars
    wing_d="M76 128 C98 120 118 136 120 170 C122 200 112 226 96 250 C84 236 72 204 70 170 C69 150 70 136 76 128 Z"
    o.append(f'<path d="{wing_d}" fill="{shade}" {S}/>')
    o.append(f'<path d="M78 134 C90 128 102 134 106 146 C96 146 86 150 78 158 Z" fill="{head}"/>')
    if not simple:
        for k,(y,w) in enumerate([(196,32),(213,27),(230,20)]):
            o.append(f'<rect x="{80+k*2}" y="{y}" width="{w}" height="11" rx="5.5" fill="{body if k%2 else belly}" opacity=".9" stroke="{KEY}" stroke-width="1.6"/>')
    # feet
    if feet_on:
        for fx in (96,112):
            o.append(f'<path d="M{fx} 254 L{fx+2} 266 M{fx-6} 270 C{fx-6} 263 {fx+8} 263 {fx+9} 270" fill="none" stroke="{KEY}" stroke-width="{kw*1.4:.1f}" stroke-linecap="round"/>')
            o.append(f'<path d="M{fx-6} 270 C{fx-6} 263 {fx+8} 263 {fx+9} 270" fill="none" stroke="{feet}" stroke-width="{kw*0.7:.1f}" stroke-linecap="round"/>')
    # head: a round, slightly tilted, with the bib running down to the chest
    o.append(f'<path d="M84 112 C74 90 82 50 112 42 C138 36 158 54 158 80 C158 98 150 110 140 116 C134 120 126 118 120 122 C112 126 102 120 96 124 C92 122 88 118 84 112 Z" fill="{head}" {S}/>')
    # eye: bare pale ring, big pupil, highlight
    o.append(f'<circle cx="128" cy="72" r="11" fill="{ring}" {S}/><circle cx="130" cy="72" r="5.6" fill="#17130F"/><circle cx="132" cy="70" r="1.6" fill="#FFFFFF"/>')
    # hooked beak
    if open_beak:
        o.append(f'<path d="M150 70 C164 70 176 80 176 94 C176 100 172 104 168 100 C166 92 160 88 150 88 Z" fill="{beak}" {S}/>')
        o.append(f'<path d="M150 94 C158 96 164 100 164 108 C158 112 150 108 148 102 Z" fill="{beak2}" {S}/>')
    else:
        o.append(f'<path d="M148 68 C164 68 176 80 176 96 C176 103 171 107 167 102 C165 94 158 90 148 92 Z" fill="{beak}" {S}/>')
        o.append(f'<path d="M148 92 C156 92 162 96 162 102 C156 106 150 104 147 100 Z" fill="{beak2}" {S}/>')
    return "".join(o)
def svg(inner,w,h,vb,bg=None):
    b=f'<rect x="-1000" y="-1000" width="4000" height="4000" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{vb}">{b}{inner}</svg>'
if __name__=='__main__':
    import cairosvg
    from PIL import Image
    cairosvg.svg2png(bytestring=svg(conure(),400,800,"0 0 200 400","#E9A46B").encode(),write_to='b2_full.png')
    heads=[("#D4505C",{}),("#8D6CC9",{}),("#E6A83A",{}),("#2E9C94",dict(body="#8FB3D1",shade="#5E86AA",belly="#BFD4E6"))]
    W=Image.new('RGB',(900,820),'#DDA99D')
    W.paste(Image.open('b2_full.png'),(0,10))
    for i,(h,kw) in enumerate(heads):
        for j,sz in enumerate([96,46,30]):
            s=svg(f'<rect x="60" y="34" width="112" height="112" fill="#F0EEE7"/>'+conure(head=h,tail=False,feet_on=False,simple=sz<50,kw=3.2 if sz>=50 else 6,**kw),sz,sz,"60 34 112 112")
            cairosvg.svg2png(bytestring=s.encode(),write_to='/tmp/h.png')
            W.paste(Image.open('/tmp/h.png'),(430+j*120,20+i*140))
    W.save('b2_sheet.png'); print('ok')
