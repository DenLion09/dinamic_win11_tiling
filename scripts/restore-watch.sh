#!/usr/bin/env bash
# Install or remove the per-user systemd path/service pair that restores the
# native KWin shortcuts when the Dinamic Win11 Tiling script is deleted or
# disabled outside scripts/uninstall.sh (for example from System Settings or
# by deleting its installed directory).
set -euo pipefail

ID="dinamic-win11-tiling"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
SCRIPTS_DIR="$DATA_HOME/kwin/scripts"
DEST="$SCRIPTS_DIR/$ID"
HELPER_DIR="$DATA_HOME/$ID"
HELPER="$HELPER_DIR/native-arrows.sh"
UNIT_DIR="$CONFIG_HOME/systemd/user"
PATH_UNIT="$UNIT_DIR/$ID-restore.path"
SERVICE_UNIT="$UNIT_DIR/$ID-restore.service"

usage() {
    echo "Uso: $0 install|remove" >&2
}

systemd_available() {
    command -v systemctl >/dev/null 2>&1 && systemctl --user daemon-reload >/dev/null 2>&1
}

write_units() {
    mkdir -p "$HELPER_DIR" "$UNIT_DIR"
    cp "$ROOT/scripts/native-arrows.sh" "$HELPER"
    chmod +x "$HELPER"

    cat > "$SERVICE_UNIT" <<EOF
[Unit]
Description=Restore KWin shortcuts after Dinamic Win11 Tiling removal
After=plasma-kwin_wayland.service

[Service]
Type=oneshot
Environment="HOME=$HOME"
Environment="XDG_CONFIG_HOME=$CONFIG_HOME"
Environment="XDG_DATA_HOME=$DATA_HOME"
Environment="XDG_STATE_HOME=$STATE_HOME"
Environment="PATH=/usr/local/bin:/usr/bin:/bin"
Environment="DBUS_SESSION_BUS_ADDRESS=unix:path=%t/bus"
ExecStart=/bin/bash "$HELPER" auto-restore
EOF

    cat > "$PATH_UNIT" <<EOF
[Unit]
Description=Watch Dinamic Win11 Tiling KWin script removal

[Path]
PathChanged=$SCRIPTS_DIR
PathChanged=$DEST
PathChanged=$CONFIG_HOME/kwinrc
Unit=$ID-restore.service

[Install]
WantedBy=default.target
EOF
}

install_watch() {
    write_units
    if systemd_available; then
        if ! systemctl --user enable --now "$ID-restore.path" >/dev/null 2>&1; then
            echo "Aviso: no se pudo activar $ID-restore.path; usa mise run uninstall para restaurar los atajos nativos." >&2
        fi
    else
        echo "Aviso: systemd de usuario no disponible; si eliminas el complemento fuera de mise run uninstall, ejecuta scripts/native-arrows.sh restore." >&2
    fi
}

remove_watch() {
    if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
        systemctl --user disable --now "$ID-restore.path" >/dev/null 2>&1 || true
        rm -f "$PATH_UNIT" "$SERVICE_UNIT"
        systemctl --user daemon-reload >/dev/null 2>&1 || true
    else
        rm -f "$PATH_UNIT" "$SERVICE_UNIT"
    fi
    rm -f "$HELPER"
    rmdir "$HELPER_DIR" 2>/dev/null || true
}

case "${1:-}" in
    install) install_watch ;;
    remove) remove_watch ;;
    *)
        usage
        exit 2
        ;;
esac
