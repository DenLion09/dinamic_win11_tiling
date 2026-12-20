#!/usr/bin/env bash
# Disable the Dinamic Win11 Tiling KWin script, remove its installed files and
# restore any KWin native shortcuts taken over by the installer.
#
# The KDE Store flow does not need this script: the package installs a systemd
# user watcher that runs native-arrows.sh auto-restore when Plasma Settings
# removes or disables the script. This helper remains the explicit developer
# uninstall path.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TOOLS="$ROOT/contents/tools"
ID="dinamic-win11-tiling"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA_HOME/kwin/scripts/$ID"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG_GLOBAL="$CONFIG_HOME/kwinrc"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"

# Stop the removal watcher first so it does not race with this explicit flow.
if [ -f "$TOOLS/restore-watch.sh" ]; then
    bash "$TOOLS/restore-watch.sh" remove
fi

if command -v kwriteconfig6 >/dev/null 2>&1; then
    kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" false
fi

# Unload first so the script's ShortcutHandlers release the keys before the
# native shortcuts are restored.
if [ -f "$TOOLS/native-arrows.sh" ]; then
    bash "$TOOLS/native-arrows.sh" unload-script || true
    # Drop the script's KGlobalAccel entries too, releasing any key still held
    # and avoiding stale "none" entries if the plugin is reinstalled later.
    bash "$TOOLS/native-arrows.sh" reset-script || \
        echo "Aviso: no se pudieron limpiar las acciones del script en KGlobalAccel." >&2
fi
rm -rf "$DEST"

# native-arrows.sh retries if the script is still releasing a key.
if [ -f "$TOOLS/native-arrows.sh" ]; then
    bash "$TOOLS/native-arrows.sh" restore || \
        echo "Aviso: algunos atajos nativos no se pudieron restaurar; ejecuta de nuevo $0." >&2
fi
rm -f "$STATE_HOME/$ID/bootstrap.ini"
rmdir "$STATE_HOME/$ID" 2>/dev/null || true

echo "Desinstalado $ID."
