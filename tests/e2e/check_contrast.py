"""Confere o contraste (WCAG 2.x) das cores definidas em css/styles.css, nos dois temas.

Uso: python3 tests/e2e/check_contrast.py
"""
import re
import sys
from pathlib import Path

CSS = (Path(__file__).resolve().parents[2] / "css" / "styles.css").read_text()


def theme_vars(selector):
    block = re.search(re.escape(selector) + r"\s*\{(.*?)\n\}", CSS, re.S).group(1)
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9a-fA-F]{6})", block))


def lum(hex_color):
    def ch(c):
        c = int(c, 16) / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (ch(hex_color[i:i + 2]) for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# (frente, fundo, mínimo exigido, o que é)
PAIRS = [
    ("text", "bg", 7.0, "texto principal"),
    ("upcoming", "bg", 7.0, "próximas linhas"),
    ("accent", "bg", 7.0, "linha atual (destaque)"),
    ("past", "bg", 7.0, "linhas anteriores (esmaecidas)"),
    ("text-muted", "bg", 7.0, "texto secundário"),
    ("text-muted", "surface", 7.0, "texto secundário em painéis"),
    ("text", "surface-2", 7.0, "texto dos botões"),
    ("accent-ink", "accent-bg", 7.0, "texto sobre botão dourado"),
    ("danger", "bg", 4.5, "mensagens de erro"),
    ("focus", "bg", 3.0, "contorno de foco"),
    ("border", "bg", 3.0, "borda de controles"),
]

failed = False
for name, sel in (("escuro", ":root,\n[data-theme=\"dark\"]"), ("claro", "[data-theme=\"light\"]")):
    v = theme_vars(sel)
    print(f"\nTema {name}")
    for fg, bg, minimum, label in PAIRS:
        r = ratio(v[fg], v[bg])
        level = "AAA" if r >= 7 else "AA" if r >= 4.5 else "3:1" if r >= 3 else "insuficiente"
        ok = r >= minimum
        failed |= not ok
        print(f"  {'ok' if ok else 'FALHOU':6} {r:5.2f}:1  {level:4}  {label} ({v[fg]} sobre {v[bg]})")

sys.exit(1 if failed else 0)
