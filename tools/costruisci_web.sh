#!/bin/bash
# Esporta il tabellone (Godot web) in build/web e ci copia accanto la pagina dei telefoni.
# Uso: tools/costruisci_web.sh [comando godot]
set -e
cd "$(dirname "$0")/.."
GODOT=${1:-godot}
rm -rf build/web
mkdir -p build/web
touch build/.gdignore
$GODOT --headless --path . --import >/dev/null 2>&1 || true
$GODOT --headless --path . --export-release "Web" build/web/index.html
test -f build/web/index.pck
cp -r web/telefono.html web/js web/css web/font web/img build/web/
# numero di versione (data e ora) per non far usare al browser i file vecchi
V=$(date -u +%Y%m%d%H%M)
sed -i "s/__VERSIONE__/$V/g" build/web/index.html
# anche la pagina dei telefoni e i suoi moduli portano il numero di versione: il telefono non riusa file vecchi
sed -i -E "s#(src=\"js/telefono\.js|href=\"css/telefono\.css)#\\1?v=$V#" build/web/telefono.html
sed -i -E "s#(from '\./[a-z_]+\.js)'#\\1?v=$V'#g" build/web/js/*.js
for f in build/web/telefono.html; do sed -i "s#js/telefono.js#js/telefono.js?v=$V#; s#css/telefono.css#css/telefono.css?v=$V#" $f; done
touch build/web/.nojekyll
echo "Pronto in build/web"
