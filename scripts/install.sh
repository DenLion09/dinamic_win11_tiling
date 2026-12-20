#!/usr/bin/env bash
# Development installer for the Dinamic Win11 Tiling KWin script.
#
# The package carries its own runtime helpers in contents/tools, so a KDE
# Store installation bootstraps itself from main.qml without this repository.
# This script copies the package into the user's KWin scripts directory and
# runs the same helpers for local development.
#
# By default the installer frees the native KWin shortcuts that clash with the
# script's Super+arrow transitions and Super+Shift+arrow resize, backing up
# their previous values so uninstall can restore them. Use
# --keep-native-arrows to leave native KWin shortcuts untouched.
# With --replace-old, also disable the legacy win11-snap-overlay plugin without
# deleting its files.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ID="dinamic-win11-tiling"
REPLACE_OLD=0
TAKE_OVER_ARROWS=1

for arg in "$@"; do
    case "$arg" in
        --replace-old) REPLACE_OLD=1 ;;
        --keep-native-arrows) TAKE_OVER_ARROWS=0 ;;
        *)
            echo "Uso: $0 [--replace-old] [--keep-native-arrows]" >&2
            exit 2
            ;;
    esac
done

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA_HOME/kwin/scripts/$ID"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG_GLOBAL="$CONFIG_HOME/kwinrc"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
STATE_DIR="$STATE_HOME/$ID"
BOOTSTRAP_MARKER="$STATE_DIR/bootstrap.ini"
REPO_TOOLS="$ROOT/contents/tools"

if ! command -v kwriteconfig6 >/dev/null 2>&1; then
    echo "Falta kwriteconfig6 (paquete kde-cli-tools)." >&2
    exit 1
fi

# Pause an existing removal watcher while reinstalling so its auto-restore does
# not race with the disable/unload/copy sequence below.
if [ -f "$REPO_TOOLS/restore-watch.sh" ]; then
    bash "$REPO_TOOLS/restore-watch.sh" remove
fi

mkdir -p "$DEST"
rm -rf "$DEST/contents" "$DEST/metadata.json"
cp -R "$ROOT/contents" "$DEST/contents"
cp "$ROOT/metadata.json" "$DEST/metadata.json"

TOOLS="$DEST/contents/tools"

# Unload any previous instance before touching shortcuts: KWin's reconfigure
# does not reload an already loaded script, and the old ShortcutHandlers must
# release their keys so the native shortcuts can be restored or freed cleanly.
kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" false
if ! bash "$TOOLS/native-arrows.sh" unload-script; then
    echo "Aviso: KWin no confirmó la descarga de $ID; se continúa con la limpieza de atajos." >&2
fi
# Remove persisted KGlobalAccel entries for the script's actions: under
# Autoloading a previous "none" would override the declared ShortcutHandler
# sequences when the script loads again.
if ! bash "$TOOLS/native-arrows.sh" reset-script; then
    echo "Aviso: no se pudieron limpiar las acciones previas del script en KGlobalAccel." >&2
fi
# Migrating from win11-snap-overlay: its actions stay autoloaded under the
# "kwin" component and grab Esc/Return/arrows/digits, hiding the picker keys.
if [ "$REPLACE_OLD" -eq 1 ]; then
    if ! bash "$TOOLS/native-arrows.sh" reset-legacy; then
        echo "Aviso: no se pudieron limpiar los atajos heredados de win11-snap-overlay." >&2
    fi
fi

if [ "$TAKE_OVER_ARROWS" -eq 0 ]; then
    if ! bash "$TOOLS/native-arrows.sh" restore; then
        echo "Aviso: algunos atajos nativos no se pudieron restaurar; se conserva el respaldo para reintentar." >&2
    fi
    echo "Atajos nativos de KWin conservados (--keep-native-arrows)."
else
    if ! bash "$TOOLS/native-arrows.sh" takeover; then
        echo "Aviso: no se pudieron liberar los atajos nativos; Super+flecha y Super+Shift+flecha pueden no registrarse." >&2
    fi
fi

kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" true

if [ "$REPLACE_OLD" -eq 1 ]; then
    kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "win11-snap-overlayEnabled" false
    echo "win11-snap-overlay deshabilitado (sus archivos no se tocan)."
fi

mkdir -p "$STATE_DIR"
MODE="takeover"
if [ "$TAKE_OVER_ARROWS" -eq 0 ]; then
    MODE="keep"
fi
printf '[bootstrap]\ndone=true\nmode=%s\n' "$MODE" > "$BOOTSTRAP_MARKER"

bash "$TOOLS/restore-watch.sh" install

if ! bash "$TOOLS/native-arrows.sh" start-script; then
    echo "Aviso: KWin no recargó los scripts habilitados; reinicia la sesión o ejecuta: systemctl --user restart plasma-kwin_wayland.service" >&2
fi

echo "Instalado y habilitado $ID en $DEST."
echo "Si KWin no lo carga en caliente, reinicia la sesión o ejecuta: systemctl --user restart plasma-kwin_wayland.service"
