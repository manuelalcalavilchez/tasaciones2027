"""Regenera los dos diccionarios oficiales con huellas de las fuentes."""
import csv
import hashlib
import io
import json
import re
from html import unescape
from pathlib import Path
from urllib.request import urlopen

FEGA = 'https://www11.fega.es/bdcsixwsp/catalogos/PRODUCTOS'
BOE = 'https://www.boe.es/buscar/act.php?id=BOE-A-2022-23047'


def generar(productos: bytes, norma: bytes) -> None:
    filas = csv.DictReader(io.StringIO(productos.decode('iso-8859-1')), delimiter=';')
    cultivos = {r['Código']: r['Cultivo'].strip() for r in filas}
    usos = {}
    for tabla in re.findall(r'<table.*?</table>', norma.decode(), re.S):
        if 'Uso SIGPAC' in tabla:
            for fila in re.findall(r'<tr.*?</tr>', tabla, re.S):
                valores = re.findall(r'<td[^>]*>([^<]+)</td>', fila)
                if len(valores) >= 2 and re.fullmatch('[A-Z]{2}', valores[-2]):
                    usos[valores[-2]] = unescape(valores[-1]).strip().rstrip('.')
    if len(cultivos) < 1100 or len(usos) < 32 or not {'CI','TH','ZV'} <= usos.keys():
        raise ValueError('Catálogos incompletos o formato modificado')
    fuentes = {url: hashlib.sha256(raw).hexdigest() for url, raw in [(FEGA, productos), (BOE, norma)]}
    salida = ''.join(f'export const {k} = {json.dumps(v, ensure_ascii=False, indent=2)};\n'
                     for k, v in [('fuentesSHA256', fuentes), ('usos', usos), ('productos', cultivos)])
    Path(__file__).resolve().parents[1].joinpath('catalogos-agrarios.js').write_text(salida, encoding='utf8')


if __name__ == '__main__':
    with urlopen(FEGA, timeout=40) as f, urlopen(BOE, timeout=40) as b:
        generar(f.read(), b.read())
