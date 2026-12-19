#!/usr/bin/env bash
# Disable the Dinamic Win11 Tiling KWin script and remove its installed files.
set -euo pipefail

ID="dinamic-win11-tiling"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA_HOME/kwin/scripts/$ID"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG_GLOBAL="$CONFIG_HOME/kwinrc"

if command -v kwriteconfig6 >/dev/null 2>&1; then
    kwriteconfig6 --file "$CONFIG_GLOBAL" --group Plugins --key "${ID}Enabled" false
fi

rm -rf "$DEST"

if command -v qdbus6 >/dev/null 2>&1; then
    qdbus6 org.kde.KWin /KWin reconfigure >/dev/null 2>&1 || true
elif command -v dbus-send >/dev/null 2>&1; then
    dbus-send --session --dest=org.kde.KWin /KWin org.kde.KWin.reconfigure >/dev/null 2>&1 || true
fi

echo "Desinstalado $ID."
