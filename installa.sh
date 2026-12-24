#!/bin/sh
# Installa Dante (Linux/macOS) dal repository o dal tarball di release.
# Uso: ./installa.sh [--prefisso CARTELLA]
# Prefisso predefinito: $DANTE_PREFIX oppure ~/.local
# Installa in <prefisso>/lib/dante e crea il comando <prefisso>/bin/dante.
# Richiede Node.js >= 18. Per compilare in nativo serve anche un
# compilatore C (cc/gcc/clang), non richiesto per l'interprete.
set -eu

PREFISSO="${DANTE_PREFIX:-$HOME/.local}"
if [ "${1:-}" = "--prefisso" ]; then
  [ -n "${2:-}" ] || { echo "Errore: --prefisso vuole una cartella" >&2; exit 2; }
  PREFISSO="$2"
elif [ -n "${1:-}" ]; then
  echo "Uso: ./installa.sh [--prefisso CARTELLA]" >&2
  exit 2
fi

SORGENTE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "Errore: Node.js non trovato: installa Node.js >= 18 da https://nodejs.org" >&2
  exit 1
fi
VERSIONE_NODE="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$VERSIONE_NODE" -lt 18 ]; then
  echo "Errore: serve Node.js >= 18 (trovato $(node --version))" >&2
  exit 1
fi
[ -f "$SORGENTE/dante.js" ] && [ -d "$SORGENTE/libreria" ] || {
  echo "Errore: dante.js/libreria non trovati accanto a installa.sh ($SORGENTE)" >&2
  exit 1
}

DESTINAZIONE="$PREFISSO/lib/dante"
mkdir -p "$DESTINAZIONE" "$PREFISSO/bin"
cp "$SORGENTE/dante.js" "$DESTINAZIONE/dante.js"
rm -rf "$DESTINAZIONE/libreria"
cp -R "$SORGENTE/libreria" "$DESTINAZIONE/libreria"
cat > "$PREFISSO/bin/dante" <<EOF
#!/bin/sh
exec node "$DESTINAZIONE/dante.js" "\$@"
EOF
chmod +x "$PREFISSO/bin/dante"

echo "Installato: $("$PREFISSO/bin/dante" versione) in $DESTINAZIONE"
case ":$PATH:" in
  *":$PREFISSO/bin:"*) echo "Provalo: dante versione" ;;
  *) echo "Aggiungi $PREFISSO/bin al PATH, poi: dante versione" ;;
esac
