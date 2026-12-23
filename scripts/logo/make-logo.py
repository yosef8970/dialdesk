import cairocffi as cairo, math, sys

def draw(S=1024, small=False, out='logo-1024.png'):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    c = cairo.Context(surf)
    c.scale(S / 1024, S / 1024)
    cx, cy = 512, 512
    R = 470
    if not small:
        for i in range(18):
            c.arc(cx, cy + 14, R + 18 - i, 0, 2 * math.pi)
            c.set_source_rgba(0.2, 0, 0.02, 0.012 * (i + 1) / 2)
            c.fill()
    ring = cairo.LinearGradient(cx - R, cy - R, cx + R, cy + R)
    ring.add_color_stop_rgb(0.0, 1.00, 0.89, 0.60)
    ring.add_color_stop_rgb(0.35, 0.83, 0.62, 0.25)
    ring.add_color_stop_rgb(0.55, 1.00, 0.93, 0.70)
    ring.add_color_stop_rgb(1.0, 0.62, 0.42, 0.14)
    Rr = 500 if small else R
    c.arc(cx, cy, Rr, 0, 2 * math.pi); c.set_source(ring); c.fill()
    r_in = (Rr - 70) if small else (R - 26)
    disc = cairo.RadialGradient(cx - 140, cy - 170, 40, cx, cy, r_in)
    disc.add_color_stop_rgb(0.0, 0.98, 0.33, 0.22)
    disc.add_color_stop_rgb(0.45, 0.80, 0.07, 0.13)
    disc.add_color_stop_rgb(1.0, 0.36, 0.01, 0.07)
    c.arc(cx, cy, r_in, 0, 2 * math.pi); c.set_source(disc); c.fill()
    if not small:
        c.arc(cx, cy, r_in - 18, 0, 2 * math.pi)
        c.set_line_width(4); c.set_source_rgba(1, 0.86, 0.55, 0.55); c.stroke()
        c.save()
        c.arc(cx, cy, r_in - 2, 0, 2 * math.pi); c.clip()
        def swoosh(width, alpha, off):
            c.save()
            c.move_to(150, 760 + off)
            c.curve_to(330, 760 + off, 520, 560 + off, 690, 360 + off)
            lg = cairo.LinearGradient(150, 760, 690, 360)
            lg.add_color_stop_rgba(0, 1, 0.9, 0.7, 0)
            lg.add_color_stop_rgba(1, 1, 0.95, 0.85, alpha)
            c.set_source(lg); c.set_line_width(width)
            c.set_line_cap(cairo.LINE_CAP_ROUND); c.stroke()
            c.restore()
        swoosh(46, 0.30, 0); swoosh(18, 0.80, 0); swoosh(10, 0.45, 70); swoosh(8, 0.35, -60)
        ox, oy, step, r = 300, 470, 74, 21
        for row in range(4):
            for col in range(3):
                if row == 3 and col != 1:
                    continue
                x, y = ox + col * step, oy + row * step
                a = 0.45 + 0.55 * (col / 2) * (1 - row / 6)
                dg = cairo.RadialGradient(x - 6, y - 6, 2, x, y, r)
                dg.add_color_stop_rgba(0, 1, 1, 1, a)
                dg.add_color_stop_rgba(1, 1, 0.85, 0.7, a * 0.8)
                c.arc(x, y, r, 0, 2 * math.pi); c.set_source(dg); c.fill()
        c.restore()
    # Jet. Small sizes: centered and bigger, inside the circle, so it reads clearly.
    c.save()
    if small:
        c.translate(560, 470); c.rotate(-math.radians(38)); sc = 1.05
    else:
        c.translate(705, 345); c.rotate(-math.radians(38)); sc = 0.95
    def P(x, y): return (x * sc, y * sc)
    if not small:
        c.save(); c.translate(12, 16)
        c.move_to(*P(250, 0)); c.line_to(*P(-190, -140)); c.line_to(*P(-100, 0)); c.line_to(*P(-190, 140)); c.close_path()
        c.set_source_rgba(0.18, 0, 0.03, 0.40); c.fill(); c.restore()
    wg = cairo.LinearGradient(*P(-190, -140), *P(250, 0))
    wg.add_color_stop_rgb(0, 1, 1, 1); wg.add_color_stop_rgb(1, 0.97, 0.95, 0.93)
    c.move_to(*P(250, 0)); c.line_to(*P(-190, -140)); c.line_to(*P(-100, 0)); c.close_path()
    c.set_source(wg); c.fill()
    lg = cairo.LinearGradient(*P(-190, 140), *P(250, 0))
    lg.add_color_stop_rgb(0, 0.86, 0.80, 0.78); lg.add_color_stop_rgb(1, 0.95, 0.92, 0.90)
    c.move_to(*P(250, 0)); c.line_to(*P(-100, 0)); c.line_to(*P(-190, 140)); c.close_path()
    c.set_source(lg); c.fill()
    if not small:
        c.move_to(*P(250, 0)); c.line_to(*P(-100, 0))
        c.set_line_width(7); c.set_source_rgba(0.85, 0.62, 0.25, 0.9); c.stroke()
    c.restore()
    if not small:
        c.save()
        c.arc(cx, cy, r_in, 0, 2 * math.pi); c.clip()
        hg = cairo.LinearGradient(0, cy - r_in, 0, cy)
        hg.add_color_stop_rgba(0, 1, 1, 1, 0.20)
        hg.add_color_stop_rgba(1, 1, 1, 1, 0)
        c.save(); c.translate(cx, cy - 170); c.scale(1.0, 0.55)
        c.arc(0, 0, r_in * 0.9, 0, 2 * math.pi); c.restore()
        c.set_source(hg); c.fill()
        c.restore()
    surf.write_to_png(out)

draw(1024, False, 'logo-1024.png')
# Small sizes: drawn large in the simple form, then shrunk by Pillow (smooth edges).
draw(1024, True, 'logo-small-1024.png')
