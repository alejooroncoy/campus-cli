#!/usr/bin/env python3
"""Genera public/app-noche.css: la versión nocturna de los colores fijos de las páginas de la app.
Volver a correrlo si cambian los colores de las hojas de SOURCES."""
import colorsys, pathlib, re

SOURCES = ["public/app-dashboard.css", "public/profes-chat.css", "public/turnitin.css", "public/campus-plus.css",
           "src/styles/profile.css", "src/styles/my-reviews.css", "src/styles/class-recordings.css",
           "src/components/campu-updates.css"]
COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\bwhite\b")

def parse(value):
    if value == "white": return (255, 255, 255, 1)
    if value.startswith("#"):
        h = value[1:]
        if len(h) in (3, 4): h = "".join(c * 2 for c in h)
        if len(h) not in (6, 8): return None
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16) / 255 if len(h) == 8 else 1)
    n = [float(x) for x in re.findall(r"[\d.]+%?", value) if not x.endswith("%")]
    return (n[0], n[1], n[2], n[3] if len(n) > 3 else 1) if len(n) >= 3 else None

def lum(c):
    f = lambda v: v / 12.92 if v <= .03928 else ((v + .055) / 1.055) ** 2.4
    r, g, b = (f(x / 255) for x in c[:3])
    return .2126 * r + .7152 * g + .0722 * b

def hsl(c):
    h, l, s = colorsys.rgb_to_hls(*(x / 255 for x in c[:3]))
    return h * 360, s, l

def vivid_warm(c):
    h, s, l = hsl(c)
    return s > .7 and 25 < h < 60 and l < .75

def blocks(css):
    """Devuelve (preludio, cuerpo) de cada bloque de primer nivel."""
    depth, start, head = 0, 0, ""
    for i, ch in enumerate(css):
        if ch == "{":
            if depth == 0: head, start = css[start:i].strip(), i + 1
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                yield head.split(";")[-1].strip(), css[start:i]
                start = i + 1

def declarations(body):
    for part in body.split(";"):
        if ":" in part:
            name, value = part.split(":", 1)
            yield name.strip().lower(), value.strip()

def night(body):
    decls = list(declarations(body))
    keeps_own_background = any(
        n.startswith("background") and any((c := parse(m)) and c[3] > .6 and (vivid_warm(c) or lum(c) < .3 and hsl(c)[1] > .5 and lum(c) > .08) for m in COLOR.findall(v))
        for n, v in decls)
    out = []
    for name, value in decls:
        if "var(" in value: continue
        colors = [c for c in (parse(m) for m in COLOR.findall(value)) if c]
        if not colors: continue
        important = " !important" if "!important" in value else ""
        c = colors[0]
        if name in ("background", "background-color"):
            solid = [x for x in colors if x[3] > .5]
            if solid and all(lum(x) > .6 and not vivid_warm(x) for x in solid):
                pale = hsl(solid[0])[2] < .975
                out.append((name, ("var(--app-sky-pale)" if pale else "var(--app-paper)") + important))
        elif name == "color":
            if not keeps_own_background and lum(c) < .3:
                h, s, _ = hsl(c)
                if h < 20 or h > 340: token = "--app-danger" if s > .4 else "--app-ink"
                elif 100 < h < 175 and s > .3: token = "--app-green"
                elif lum(c) < .04: token = "--app-ink"
                elif 185 < h < 215 and s > .7: token = "--app-link"
                else: token = "--app-muted"
                out.append((name, f"var({token})" + important))
        elif name.startswith("border") and "radius" not in name:
            if lum(c) > .45 and not vivid_warm(c):
                side = name if name.endswith("-color") else ("border-color" if name == "border" else name + "-color")
                if "width" not in name and "style" not in name: out.append((side, "var(--app-line)" + important))
    return ";".join(f"{n}:{v}" for n, v in out)

def prefix(selectors):
    out = []
    for sel in re.split(r",(?![^()]*\))", selectors):
        sel = sel.strip()
        if not sel or sel.startswith(("html", ":root", "body", "from", "to")) or "%" in sel or "app-button" in sel or "app-mobile-nav" in sel:
            continue
        out.append("html.night body.campus-app-body " + sel)
    return ",".join(out)

def convert(css):
    result = []
    for head, body in blocks(css):
        if head.startswith(("@media", "@supports", "@container")):
            inner = convert(body)
            if inner: result.append(f"{head}{{\n{inner}\n}}")
        elif not head.startswith("@"):
            decls, selector = night(body), prefix(head)
            if decls and selector: result.append(f"{selector}{{{decls}}}")
    return "\n".join(result)

root = pathlib.Path(__file__).resolve().parent.parent
sheets = [f"/* {p} */\n" + convert(re.sub(r"/\*.*?\*/", "", (root / p).read_text(), flags=re.S)) for p in SOURCES if (root / p).exists()]
(root / "public/app-noche.css").write_text("/* Generado por scripts/build-night-styles.py. No editar a mano. */\n" + "\n".join(sheets) + "\n")
