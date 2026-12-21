#!/usr/bin/env bash
# Install or remove the per-user systemd path/service pair that restores the
# native KWin shortcuts when the Dinamic Win11 Tiling script is deleted or
# disabled outside uninstall.sh (for example from System Settings or by
# deleting its installed directory).
#
# This helper ships inside the KWin package (contents/tools) and can be
# executed by the systemd bootstrap unit written by main.qml on first load.
set -euo pipefail

ID="dinamic-win11-tiling"
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
SCRIPTS_DIR="$DATA_HOME/kwin/scripts"
DEST="$SCRIPTS_DIR/$ID"
HELPER_DIR="$DATA_HOME/$ID"
HELPER="$HELPER_DIR/native-arrows.sh"
HELPER_WATCH="$HELPER_DIR/restore-watch.sh"
UNIT_DIR="$CONFIG_HOME/systemd/user"
PATH_UNIT="$UNIT_DIR/$ID-restore.path"
SERVICE_UNIT="$UNIT_DIR/$ID-restore.service"
BOOTSTRAP_UNIT="$UNIT_DIR/$ID-bootstrap.service"
WATCHER_STATE="$STATE_HOME/$ID/watcher.ini"

usage() {
    echo "Uso: $0 install|remove" >&2
}

systemd_available() {
    command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1
}

write_state() {
    mkdir -p "$(dirname "$WATCHER_STATE")"
    printf '[watcher]\ninstalled=%s\n' "$1" > "$WATCHER_STATE"
}

write_units() {
    mkdir -p "$HELPER_DIR" "$UNIT_DIR"
    if [[ "$SELF_DIR/native-arrows.sh" != "$HELPER" ]]; then
        cp "$SELF_DIR/native-arrows.sh" "$HELPER"
    fi
    if [[ "$SELF_DIR/restore-watch.sh" != "$HELPER_WATCH" ]]; then
        cp "$SELF_DIR/restore-watch.sh" "$HELPER_WATCH"
    fi
    chmod +x "$HELPER" "$HELPER_WATCH"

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
# Scope to the package directory and kwinrc; PathChanged=$DEST also fires when
# the directory is removed. Watching kwin/scripts would fire for other scripts.
PathChanged=$DEST
PathChanged=$CONFIG_HOME/kwinrc
Unit=$ID-restore.service

[Install]
WantedBy=default.target
EOF
}

install_watch() {
    write_units
    local status="unsupported"
    if systemd_available; then
        systemctl --user daemon-reload >/dev/null 2>&1 || true
        if systemctl --user enable --now "$ID-restore.path" >/dev/null 2>&1; then
            status="true"
        else
            echo "Aviso: no se pudo activar $ID-restore.path; usa mise run uninstall o contents/tools/native-arrows.sh restore para restaurar los atajos nativos." >&2
        fi
    else
        echo "Aviso: systemd de usuario no disponible; si eliminas el complemento fuera de mise run uninstall, ejecuta contents/tools/native-arrows.sh restore." >&2
    fi
    write_state "$status"
    # The bootstrap unit written by main.qml only needs to run once.
    rm -f "$BOOTSTRAP_UNIT"
    if systemd_available; then
        systemctl --user daemon-reload >/dev/null 2>&1 || true
    fi
}

remove_watch() {
    if systemd_available; then
        systemctl --user disable --now "$ID-restore.path" >/dev/null 2>&1 || true
    fi
    rm -f "$PATH_UNIT" "$SERVICE_UNIT" "$BOOTSTRAP_UNIT"
    rm -f "$HELPER" "$HELPER_WATCH"
    rmdir "$HELPER_DIR" 2>/dev/null || true
    rm -f "$WATCHER_STATE"
    if systemd_available; then
        systemctl --user daemon-reload >/dev/null 2>&1 || true
    fi
}

case "${1:-}" in
    install) install_watch ;;
    remove) remove_watch ;;
    *)
        usage
        exit 2
        ;;
esac
