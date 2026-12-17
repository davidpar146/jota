#!/usr/bin/env bash
# Une los .gs en dist/JOTA_servidor.gs (el archivo que se pega en el editor de Apps Script).
set -e
cd "$(dirname "$0")"
mkdir -p dist
{
  echo "/**"
  echo " * JOTA · servidor (Apps Script) en un solo archivo, para pegar en el editor."
  echo " * Generado a partir de los .gs de apps-script/ (mismo orden). No editar aquí: editar los .gs y regenerar."
  echo " */"
  for f in $(ls *.gs | sort); do echo; echo "// ===================== $f ====================="; cat "$f"; done
} > dist/JOTA_servidor.gs
echo "dist/JOTA_servidor.gs listo"
