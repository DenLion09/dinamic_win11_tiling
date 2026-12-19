#!/usr/bin/env bash
# Install and enable the Dinamic Win11 Tiling KWin script for the current user.
# With --replace-old, also disable the legacy win11-snap-overlay plugin without
# deleting its files.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ID="dinamic-win11-tiling"
REPLACE_OLD=0

for arg in "$@"; do
    case "$arg" in
        --replace-old) REPLACE_OLD=1 ;;
        *)
            echo "Uso: $0 [--replace-old]" >&2
            exit 2
            ;;
    esac
done

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA_HOME/kwin/scripts/$ID"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG_GLOBAL="$CONFIG_HOME/kwinrc"

if ! command -v kwriteconfig6 >/dev/null 2>&1; then
    echo "Falta kwriteconfig6 (paquete kde-cli-tools)." >&2
    exit 1
fi

mkdir -p "$DEST"
rm -rf "$DEST/contents" "$DEST/metadata.json"
cp -R "$ROOT/contents" "$DEST/contents"
cp "$ROOT/metadata.json" "$DEST/metadata.json"

kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" true

if [ "$REPLACE_OLD" -eq 1 ]; then
    kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "win11-snap-overlayEnabled" false
    echo "win11-snap-overlay deshabilitado (sus archivos no se tocan)."
fi

if command -v qdbus6 >/dev/null 2>&1; then
    qdbus6 org.kde.KWin /KWin reconfigure >/dev/null 2>&1 || true
elif command -v dbus-send >/dev/null 2>&1; then
    dbus-send --session --dest=org.kde.KWin /KWin org.kde.KWin.reconfigure >/dev/null 2>&1 || true
fi

echo "Instalado y habilitado $ID en $DEST."
echo "Si KWin no lo carga en caliente, reinicia la sesión o ejecuta: systemctl --user restart plasma-kwin_wayland.service"
