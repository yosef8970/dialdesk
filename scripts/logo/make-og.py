import cairocffi as cairo, math
W, H = 1200, 630
s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
bg = cairo.RadialGradient(330, 250, 40, 600, 315, 900)
bg.add_color_stop_rgb(0, 0.62, 0.05, 0.11); bg.add_color_stop_rgb(1, 0.30, 0.01, 0.06)
c.rectangle(0, 0, W, H); c.set_source(bg); c.fill()
logo = cairo.ImageSurface.create_from_png('logo-512.png')
c.save(); c.translate(60, 105); c.scale(420 / 512, 420 / 512); c.set_source_surface(logo, 0, 0); c.paint(); c.restore()
c.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
c.set_font_size(124); c.set_source_rgb(1, 1, 1); c.move_to(540, 285); c.show_text('Dialjet')
c.set_source_rgba(1, 0.86, 0.55, 0.9); c.rectangle(544, 318, 120, 6); c.fill()
c.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
c.set_font_size(37); c.set_source_rgb(1, 0.95, 0.92)
for i, line in enumerate(['Email, maps, weather and more', 'from any phone, even a landline.']):
    c.move_to(542, 392 + i * 54); c.show_text(line)
s.write_to_png('og-image.png')
