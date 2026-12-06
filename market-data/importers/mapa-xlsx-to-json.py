#!/usr/bin/env python3
"""Convert the MAPA 2024 definitive XLSX tables to normalized import JSON.
Uses only Python's standard library; does not scrape portals or infer missing values.
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {
    'a': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'p': 'http://schemas.openxmlformats.org/package/2006/relationships',
}
SOURCE_URL = 'https://www.mapa.gob.es/dam/mapa/contenido/estadisticas/temas/estadisticas-agrarias/1.economicas/encuesta-de-precios-de-la-tierra/precios-medios-anuales-de-las-tierras-de-uso-agrario--resultados-2024_definitivos.xlsx'
CROP_NAMES = {'ARZ':'Arrozal','CBP':'Cultivos bajo plástico','CIT':'Cítricos','FCR':'Frutal carnoso regadío','FCS':'Frutal carnoso secano','FSR':'Frutos secos regadío','FSS':'Frutos secos secano','HUE':'Huerta','OLR':'Olivar regadío','OLS':'Olivar secano','PLT':'Platanera','PRD':'Prados','PST':'Pastizal','SBT':'Cultivos tropicales y subtropicales','TAR':'Tierras arables regadío','TAS':'Tierras arables secano','VIR':'Viñedo regadío','VIS':'Viñedo secano'}
REGIONS = {
    'ANDALUCÍA': ('01', 'Andalucía'), 'ARAGÓN': ('02', 'Aragón'),
    'P. DE ASTURIAS': ('03', 'Principado de Asturias'), 'PRINCIPADO DE ASTURIAS': ('03', 'Principado de Asturias'),
    'ILLES BALEARS': ('04', 'Illes Balears'), 'BALEARES': ('04', 'Illes Balears'),
    'CANARIAS': ('05', 'Canarias'), 'CANTABRIA': ('06', 'Cantabria'),
    'CASTILLA Y LEÓN': ('07', 'Castilla y León'), 'CASTILLA-LA MANCHA': ('08', 'Castilla-La Mancha'),
    'CATALUÑA': ('09', 'Cataluña'), 'COMUNITAT VALENCIANA': ('10', 'Comunitat Valenciana'),
    'EXTREMADURA': ('11', 'Extremadura'), 'GALICIA': ('12', 'Galicia'),
    'COMUNIDAD DE MADRID': ('13', 'Comunidad de Madrid'), 'REGIÓN DE MURCIA': ('14', 'Región de Murcia'),
    'C. FORAL DE NAVARRA': ('15', 'Comunidad Foral de Navarra'), 'NAVARRA': ('15', 'Comunidad Foral de Navarra'),
    'PAÍS VASCO': ('16', 'País Vasco'), 'LA RIOJA': ('17', 'La Rioja'),
}

def col_index(cell_ref):
    letters = re.match(r'[A-Z]+', cell_ref).group(0)
    value = 0
    for char in letters:
        value = value * 26 + ord(char) - 64
    return value - 1

def load_workbook(path):
    archive = zipfile.ZipFile(path)
    workbook = ET.fromstring(archive.read('xl/workbook.xml'))
    relationships = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
    rel_map = {item.attrib['Id']: item.attrib['Target'] for item in relationships}
    shared = []
    if 'xl/sharedStrings.xml' in archive.namelist():
        root = ET.fromstring(archive.read('xl/sharedStrings.xml'))
        shared = [''.join(node.text or '' for node in item.findall('.//a:t', NS)) for item in root.findall('a:si', NS)]
    sheets = {}
    for sheet in workbook.findall('a:sheets/a:sheet', NS):
        target = rel_map[sheet.attrib['{' + NS['r'] + '}id']].lstrip('/')
        if not target.startswith('xl/'): target = 'xl/' + target
        root = ET.fromstring(archive.read(target))
        rows = {}
        for row in root.findall('.//a:sheetData/a:row', NS):
            values = {}
            for cell in row.findall('a:c', NS):
                ref = cell.attrib.get('r', '')
                value_node = cell.find('a:v', NS)
                value = value_node.text if value_node is not None else None
                if cell.attrib.get('t') == 's' and value is not None:
                    value = shared[int(value)]
                elif cell.attrib.get('t') == 'inlineStr':
                    value = ''.join(node.text or '' for node in cell.findall('.//a:t', NS))
                values[col_index(ref)] = value
            rows[int(row.attrib['r'])] = values
        sheets[sheet.attrib['name']] = rows
    return sheets

def number(value):
    if value is None or str(value).strip() == '': return None
    try: return float(value)
    except (TypeError, ValueError): return None

def main():
    if len(sys.argv) not in (2, 3):
        raise SystemExit('Uso: mapa-xlsx-to-json.py archivo.xlsx [salida.json]')
    source = Path(sys.argv[1])
    output = Path(sys.argv[2]) if len(sys.argv) == 3 else None
    sheets = load_workbook(source)
    rows = []
    # Province-specific 2024 values: one row per province and crop group.
    province_sheet = sheets.get('Cuadro 20_PT_2024_provinciales')
    if province_sheet is None:
        raise SystemExit('No se encuentra el cuadro provincial 2024 esperado; no se ha importado nada.')
    headers = province_sheet.get(4, {})
    crop_columns = {idx: str(value).strip() for idx, value in headers.items() if idx >= 2 and value and re.fullmatch(r'[A-Z]{3}', str(value).strip())}
    province_count = 0
    for row_number, cells in province_sheet.items():
        if row_number <= 4: continue
        province_code = cells.get(0)
        province_name = cells.get(1)
        if not province_code or not province_name or not str(province_code).strip().isdigit(): continue
        province_count += 1
        for idx, crop_group in crop_columns.items():
            price = number(cells.get(idx))
            if price is None: continue
            rows.append({
                'datasetYear': 2024, 'baseYear': 2020, 'geographyLevel': 'province',
                'provinceCode': str(int(province_code)).zfill(2), 'provinceName': str(province_name).strip(),
                'cropGroup': crop_group, 'cropName': CROP_NAMES.get(crop_group, crop_group), 'priceEurHa': round(price, 2),
                'metadata': {'sourceUrl': SOURCE_URL, 'workbook': source.name, 'table': 'Cuadro 20 provincial 2024', 'unit': 'EUR/ha'},
            })
    # Autonomous-community series 2020-2024, one row per region, year and crop group.
    for sheet_name, table in sheets.items():
        match = re.fullmatch(r'Cuadro_\d+_([A-Z]{3})', sheet_name)
        if not match: continue
        crop_group = match.group(1)
        for row_number, cells in table.items():
            if row_number < 6: continue
            region_raw = str(cells.get(1) or '').strip()
            region = REGIONS.get(region_raw.upper())
            if not region: continue
            region_code, region_name = region
            for offset, year in enumerate(range(2020, 2025), start=4):
                price = number(cells.get(offset))
                if price is None: continue
                rows.append({
                    'datasetYear': year, 'baseYear': 2020, 'geographyLevel': 'autonomous_community',
                    'regionCode': region_code, 'regionName': region_name,
                    'cropGroup': crop_group, 'cropName': CROP_NAMES.get(crop_group, crop_group), 'priceEurHa': round(price, 2),
                    'metadata': {'sourceUrl': SOURCE_URL, 'workbook': source.name, 'table': sheet_name, 'unit': 'EUR/ha'},
                })
    if not rows: raise SystemExit('No se han extraído filas; archivo no reconocido o estructura cambiada.')
    payload = {'sourceCode': 'MAPA_TIERRAS', 'sourceUrl': SOURCE_URL, 'dataset': 'MAPA Precios Medios Anuales de las Tierras de Uso Agrario', 'baseYear': 2020, 'records': rows}
    encoded = json.dumps(payload, ensure_ascii=False, indent=2)
    if output:
        output.write_text(encoded + '\n', encoding='utf-8')
        print(f'Archivo generado: {output} | registros: {len(rows)} | provincias: {province_count} | grupos provinciales: {len(crop_columns)}')
    else:
        print(encoded)

if __name__ == '__main__':
    main()
