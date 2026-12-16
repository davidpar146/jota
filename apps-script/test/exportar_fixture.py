"""Convierte JOTA_DB_inicial.xlsx (privado; pase su ruta) en test/fixtures/jota_db_inicial.json
(pestaña -> lista de filas, la primera es el encabezado). Uso:
    python3 test/exportar_fixture.py [ruta_xlsx]
"""
import datetime, json, os, sys
import openpyxl

AQUI = os.path.dirname(os.path.abspath(__file__))
xlsx = sys.argv[1] if len(sys.argv) > 1 else os.path.join(AQUI, '..', '..', 'carga', 'JOTA_DB_inicial.xlsx')
wb = openpyxl.load_workbook(xlsx, data_only=True)

def celda(v):
    if v is None:
        return ''
    if isinstance(v, datetime.datetime):
        return v.strftime('%Y-%m-%d %H:%M') if (v.hour or v.minute) else v.strftime('%Y-%m-%d')
    if isinstance(v, datetime.date):
        return v.strftime('%Y-%m-%d')
    return v

out = {ws.title: [[celda(v) for v in fila] for fila in ws.iter_rows(values_only=True)] for ws in wb}
dest = os.path.join(AQUI, 'fixtures', 'jota_db_inicial.json')
with open(dest, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False)
print('escrito', dest, {k: len(v) - 1 for k, v in out.items()})
