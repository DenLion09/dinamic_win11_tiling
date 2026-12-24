#!/usr/bin/env bash
# Install or remove the per-user systemd path/service pair that restores the
# native KWin shortcuts when the Dinamic Win11 Tiling script is deleted or
# disabled outside uninstall.sh (for example from System Settings or by
# deleting its installed directory).
#
# This helper ships inside the KWin package (contents/tools) and can be
# executed by the systemd bootstrap unit written by main.qml on first load.
set -euo pipefail
umask 077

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

# Quote a value for a systemd unit setting (Environment=, PathChanged=...):
# double quotes with C-style escapes, and '%' doubled for systemd specifier
# expansion. Control characters are rejected because they cannot be
# represented safely in a unit line.
systemd_quote() {
    local s="$1"
    if [[ "$s" == *[[:cntrl:]]* ]]; then
        return 1
    fi
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//%/%%}"
    printf '"%s"' "$s"
}

# PathChanged= does not process quotes or backslash escapes (they stay part of
# the path); only systemd specifier expansion applies, so '%' must be doubled
# and the value is written raw.
systemd_path() {
    local s="$1"
    if [[ "$s" == *[[:cntrl:]]* ]]; then
        return 1
    fi
    s="${s//%/%%}"
    printf '%s' "$s"
}

# Quote one ExecStart= argument; additionally escapes '$' as '$$' so systemd
# does not expand environment variables inside the value.
systemd_exec_arg() {
    local s="$1"
    if [[ "$s" == *[[:cntrl:]]* ]]; then
        return 1
    fi
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//%/%%}"
    s="${s//\$/\$\$}"
    printf '"%s"' "$s"
}

# Refuse to install helpers through symlinks or entries owned by another user.
# The watcher later executes these files, so the 0700 helper directory and
# copies must be real entries owned by the session user (SRS 2 / 9.3).
check_helper_targets() {
    local path
    if [[ -L "$HELPER_DIR" ]] || { [[ -e "$HELPER_DIR" ]] && [[ ! -d "$HELPER_DIR" ]]; }; then
        echo "Aviso: $HELPER_DIR no es un directorio seguro (enlace simbólico o tipo incorrecto); no se instaló el vigilante." >&2
        return 1
    fi
    if [[ -e "$HELPER_DIR" && ! -O "$HELPER_DIR" ]]; then
        echo "Aviso: $HELPER_DIR no pertenece al usuario actual; no se instaló el vigilante." >&2
        return 1
    fi
    for path in "$HELPER" "$HELPER_WATCH"; do
        if [[ -L "$path" ]]; then
            echo "Aviso: $path es un enlace simbólico; no se instaló el vigilante." >&2
            return 1
        fi
        if [[ -e "$path" && ( ! -f "$path" || ! -O "$path" ) ]]; then
            echo "Aviso: $path no es un archivo regular del usuario actual; no se instaló el vigilante." >&2
            return 1
        fi
    done
    return 0
}

write_units() {
    local env_home env_config env_data env_state exec_helper path_dest path_kwinrc
    if ! env_home="$(systemd_quote "HOME=$HOME")" \
            || ! env_config="$(systemd_quote "XDG_CONFIG_HOME=$CONFIG_HOME")" \
            || ! env_data="$(systemd_quote "XDG_DATA_HOME=$DATA_HOME")" \
            || ! env_state="$(systemd_quote "XDG_STATE_HOME=$STATE_HOME")" \
            || ! exec_helper="$(systemd_exec_arg "$HELPER")" \
            || ! path_dest="$(systemd_path "$DEST")" \
            || ! path_kwinrc="$(systemd_path "$CONFIG_HOME/kwinrc")"; then
        echo "Aviso: las rutas de usuario contienen caracteres de control; no se escribieron las unidades del vigilante." >&2
        return 1
    fi

    if ! check_helper_targets; then
        return 1
    fi

    install -d -m 0700 "$HELPER_DIR"
    chmod 0700 "$HELPER_DIR"
    mkdir -p "$UNIT_DIR"
    if [[ "$SELF_DIR/native-arrows.sh" != "$HELPER" ]]; then
        install -m 0700 "$SELF_DIR/native-arrows.sh" "$HELPER"
    fi
    if [[ "$SELF_DIR/restore-watch.sh" != "$HELPER_WATCH" ]]; then
        install -m 0700 "$SELF_DIR/restore-watch.sh" "$HELPER_WATCH"
    fi
    chmod 0700 "$HELPER" "$HELPER_WATCH"

    {
        printf '%s\n' \
            "[Unit]" \
            "Description=Restore KWin shortcuts after Dinamic Win11 Tiling removal" \
            "After=plasma-kwin_wayland.service" \
            "" \
            "[Service]" \
            "Type=oneshot" \
            "NoNewPrivileges=yes" \
            "UMask=0077" \
            "PrivateTmp=yes" \
            "Environment=$env_home" \
            "Environment=$env_config" \
            "Environment=$env_data" \
            "Environment=$env_state" \
            'Environment="PATH=/usr/local/bin:/usr/bin:/bin"' \
            'Environment="DBUS_SESSION_BUS_ADDRESS=unix:path=%t/bus"' \
            "ExecStart=/bin/bash $exec_helper auto-restore"
    } > "$SERVICE_UNIT"

    {
        printf '%s\n' \
            "[Unit]" \
            "Description=Watch Dinamic Win11 Tiling KWin script removal" \
            "" \
            "[Path]" \
            "# Scope to the package directory and kwinrc; PathChanged= also fires" \
            "# when the directory is removed. Watching kwin/scripts would fire for" \
            "# other scripts." \
            "PathChanged=$path_dest" \
            "PathChanged=$path_kwinrc" \
            "Unit=$ID-restore.service" \
            "" \
            "[Install]" \
            "WantedBy=default.target"
    } > "$PATH_UNIT"
}

install_watch() {
    if ! write_units; then
        write_state "unsupported"
        rm -f "$BOOTSTRAP_UNIT"
        if systemd_available; then
            systemctl --user daemon-reload >/dev/null 2>&1 || true
        fi
        return 0
    fi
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
