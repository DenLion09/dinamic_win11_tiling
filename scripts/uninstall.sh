#!/usr/bin/env bash
# Disable the Dinamic Win11 Tiling KWin script, remove its installed files and
# restore any KWin native shortcuts taken over by the installer.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ID="dinamic-win11-tiling"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA_HOME/kwin/scripts/$ID"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG_GLOBAL="$CONFIG_HOME/kwinrc"

reconfigure_kwin() {
    if command -v qdbus6 >/dev/null 2>&1; then
        qdbus6 org.kde.KWin /KWin reconfigure >/dev/null 2>&1 || true
    elif command -v dbus-send >/dev/null 2>&1; then
        dbus-send --session --dest=org.kde.KWin /KWin org.kde.KWin.reconfigure >/dev/null 2>&1 || true
    fi
}

if command -v kwriteconfig6 >/dev/null 2>&1; then
    kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" false
fi

# Unload first so the script's ShortcutHandlers release the keys before the
# native shortcuts are restored; the pause lets deferred destruction finish.
reconfigure_kwin
sleep 0.5
rm -rf "$DEST"

# native-arrows.sh retries if the script is still releasing a key.
if [ -f "$SCRIPT_DIR/native-arrows.sh" ]; then
    bash "$SCRIPT_DIR/native-arrows.sh" restore || \
        echo "Aviso: algunos atajos nativos no se pudieron restaurar; ejecuta de nuevo $0." >&2
fi

echo "Desinstalado $ID."
