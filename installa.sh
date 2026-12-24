#!/bin/sh
# Installa Dante (Linux/macOS) dal repository o dal tarball di release.
# Uso: sh installa.sh [--prefisso CARTELLA]  (o ./installa.sh se eseguibile)
# Prefisso predefinito: $DANTE_PREFIX oppure ~/.local
# Installa in <prefisso>/lib/dante e crea il comando <prefisso>/bin/dante.
# Richiede Node.js >= 18. Per compilare in nativo serve anche un
# compilatore C (cc/gcc/clang), non richiesto per l'interprete.
set -eu

# F-11: argomenti rigorosi e HOME assente = errore italiano, niente
# "parameter not set" grezzo ne' argomenti extra ignorati in silenzio
PREFISSO="${DANTE_PREFIX:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --prefisso)
      [ -n "${2:-}" ] || { echo "Errore: --prefisso vuole una cartella" >&2; exit 2; }
      [ -z "${PREFISSO_DA_ARG:-}" ] || { echo "Errore: --prefisso dato due volte: scegline uno" >&2; exit 2; }
      PREFISSO="$2"; PREFISSO_DA_ARG=1; shift 2 ;;
    --aiuto|-h)
      echo "Uso: ./installa.sh [--prefisso CARTELLA]"; exit 0 ;;
    *)
      echo "Errore: argomento non riconosciuto: $1" >&2
      echo "Uso: ./installa.sh [--prefisso CARTELLA]" >&2; exit 2 ;;
  esac
done
if [ -z "$PREFISSO" ]; then
  if [ -z "${HOME:-}" ]; then
    echo "Errore: HOME non impostata: indica dove installare con --prefisso CARTELLA (o DANTE_PREFIX)" >&2
    exit 2
  fi
  PREFISSO="$HOME/.local"
fi

# Niente "--": dirname BSD/macOS non lo accetta come opzione.
SORGENTE="$(CDPATH= cd "$(dirname "$0")" && pwd)"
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

# Prefisso assoluto: il wrapper bin/dante deve funzionare da ogni cwd.
mkdir -p "$PREFISSO"
PREFISSO="$(cd "$PREFISSO" && pwd)"
DESTINAZIONE="$PREFISSO/lib/dante"
mkdir -p "$DESTINAZIONE" "$PREFISSO/bin"
cp "$SORGENTE/dante.js" "$DESTINAZIONE/dante.js"
rm -rf "$DESTINAZIONE/libreria"
cp -R "$SORGENTE/libreria" "$DESTINAZIONE/libreria"
# F-03: destinazione tra apici singoli con escape, così prefissi con
# $, " o \ non rompono il wrapper (prima: "Installato" falso, exit 0)
DESTINAZIONE_ESCAPATA=$(printf '%s' "$DESTINAZIONE" | sed "s/'/'\\\\''/g")
cat > "$PREFISSO/bin/dante" <<EOF
#!/bin/sh
exec node '$DESTINAZIONE_ESCAPATA/dante.js' "\$@"
EOF
chmod 755 "$PREFISSO/bin/dante"

# F-11: niente falso successo: il comando installato deve rispondere
if ! VERSIONE_INSTALLATA="$("$PREFISSO/bin/dante" versione)"; then
  echo "Errore: installazione non riuscita: $PREFISSO/bin/dante versione e' fallito" >&2
  exit 1
fi
echo "Installato: $VERSIONE_INSTALLATA in $DESTINAZIONE"
case ":$PATH:" in
  *":$PREFISSO/bin:"*) echo "Provalo: dante versione" ;;
  *) echo "Aggiungi $PREFISSO/bin al PATH, poi: dante versione" ;;
esac
