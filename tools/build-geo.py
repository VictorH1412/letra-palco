"""
build-geo.py — Gera os dados do mapa usados pelo app (funciona sem internet):

  data/brasil.json     contorno dos 27 estados, simplificado, já projetado
  data/municipios.json todos os municípios (nome, UF, latitude, longitude)

Fontes:
  - Estados: Natural Earth, admin 1 (escala 1:50m) — domínio público
    https://github.com/nvkelso/natural-earth-vector
  - Municípios: kelvins/municipios-brasileiros (licença MIT), dados do IBGE
    https://github.com/kelvins/municipios-brasileiros

Uso:  python3 tools/build-geo.py ne_50m_admin_1_states_provinces.geojson municipios.csv
"""
import csv
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LON0, LAT0 = -54.0, -15.0
KX = math.cos(math.radians(LAT0))
TOL = 0.06  # tolerância da simplificação (graus)

UF_CODE = {11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB',
           26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS',
           51: 'MT', 52: 'GO', 53: 'DF'}
UF_NAME = {'AC': 'Acre', 'AL': 'Alagoas', 'AP': 'Amapá', 'AM': 'Amazonas', 'BA': 'Bahia', 'CE': 'Ceará', 'DF': 'Distrito Federal',
           'ES': 'Espírito Santo', 'GO': 'Goiás', 'MA': 'Maranhão', 'MT': 'Mato Grosso', 'MS': 'Mato Grosso do Sul', 'MG': 'Minas Gerais',
           'PA': 'Pará', 'PB': 'Paraíba', 'PR': 'Paraná', 'PE': 'Pernambuco', 'PI': 'Piauí', 'RJ': 'Rio de Janeiro', 'RN': 'Rio Grande do Norte',
           'RS': 'Rio Grande do Sul', 'RO': 'Rondônia', 'RR': 'Roraima', 'SC': 'Santa Catarina', 'SP': 'São Paulo', 'SE': 'Sergipe', 'TO': 'Tocantins'}


def project(lon, lat):
    """Mesma projeção do js/mapa.js (equiretangular ajustada ao Brasil), em centésimos de grau."""
    return round((lon - LON0) * KX * 100), round(-(lat - LAT0) * 100)


def perp(p, a, b):
    (x, y), (x1, y1), (x2, y2) = p, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == dy == 0:
        return math.hypot(x - x1, y - y1)
    return abs(dy * x - dx * y + x2 * y1 - y2 * x1) / math.hypot(dx, dy)


def simplify(points, tol):
    """Douglas-Peucker."""
    if len(points) < 4:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = 0, None
        for k in range(i + 1, j):
            d = perp(points[k], points[i], points[j])
            if d > best:
                best, idx = d, k
        if idx is not None and best > tol:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    return [p for p, k in zip(points, keep) if k]


def ring_path(ring):
    pts = simplify([tuple(p[:2]) for p in ring], TOL)
    if len(pts) < 4:
        return ''
    xy = [project(lon, lat) for lon, lat in pts]
    out = [f'M{xy[0][0]} {xy[0][1]}']
    for (x0, y0), (x, y) in zip(xy, xy[1:]):
        out.append(f'l{x - x0} {y - y0}')
    return ''.join(out) + 'z'


def main(states_path, cities_path):
    geo = json.loads(Path(states_path).read_text(encoding='utf-8'))
    states = {}
    for f in geo['features']:
        p = f['properties']
        if p.get('adm0_a3') != 'BRA':
            continue
        uf = p['postal']
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        # Ilhas muito pequenas somem (não aparecem no tamanho do mapa).
        paths = []
        for poly in polys:
            ring = poly[0]
            lons = [c[0] for c in ring]
            lats = [c[1] for c in ring]
            if (max(lons) - min(lons)) * (max(lats) - min(lats)) < 0.01:
                continue
            d = ring_path(ring)
            if d:
                paths.append(d)
        states[uf] = {'name': UF_NAME[uf], 'd': ''.join(paths)}
    out = {
        'source': 'Natural Earth (domínio público), estados 1:50m, simplificado',
        'projection': {'lon0': LON0, 'lat0': LAT0, 'scale': 100},
        'states': dict(sorted(states.items())),
    }
    (ROOT / 'data' / 'brasil.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    by_uf = {}
    with open(cities_path, encoding='utf-8') as fh:
        for row in csv.DictReader(fh):
            uf = UF_CODE[int(row['codigo_uf'])]
            by_uf.setdefault(uf, []).append([row['nome'], round(float(row['latitude']), 3), round(float(row['longitude']), 3)])
    for uf in by_uf:
        by_uf[uf].sort(key=lambda r: r[0])
    cities = {
        'source': 'kelvins/municipios-brasileiros (MIT), dados do IBGE',
        'fields': ['nome', 'latitude', 'longitude'],
        'uf': dict(sorted(by_uf.items())),
    }
    (ROOT / 'data' / 'municipios.json').write_text(json.dumps(cities, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    n = sum(len(v) for v in by_uf.values())
    print(f'{len(states)} estados, {n} municípios')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
