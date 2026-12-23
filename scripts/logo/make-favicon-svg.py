# The simple small logo as a vector icon (favicon.svg): ring, red disc, white jet.
import math
def pt(x, y, tx, ty, a, sc):
    x, y = x * sc, y * sc
    return (tx + x * math.cos(a) - y * math.sin(a), ty + x * math.sin(a) + y * math.cos(a))
a = -math.radians(38); f = 64 / 1024
P = lambda x, y: pt(x, y, 560, 470, a, 1.05)
up = [P(250, 0), P(-190, -140), P(-100, 0)]; lo = [P(250, 0), P(-100, 0), P(-190, 140)]
d = lambda pts: 'M' + ' L'.join(f'{x*f:.2f},{y*f:.2f}' for x, y in pts) + 'Z'
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe399"/><stop offset=".35" stop-color="#d49e40"/><stop offset=".55" stop-color="#ffedb3"/><stop offset="1" stop-color="#9e6b24"/></linearGradient><radialGradient id="r" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="#fa5438"/><stop offset=".45" stop-color="#cc1221"/><stop offset="1" stop-color="#5c0212"/></radialGradient></defs><circle cx="32" cy="32" r="31.25" fill="url(#g)"/><circle cx="32" cy="32" r="26.9" fill="url(#r)"/><path d="{d(up)}" fill="#fff"/><path d="{d(lo)}" fill="#e6ddd9"/></svg>'''
open('favicon.svg', 'w').write(svg)
