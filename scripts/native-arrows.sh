#!/usr/bin/env bash
# Take over or restore the KWin native shortcuts that clash with the
# script's Super+arrow transitions and Super+Shift+arrow tiling resize.
#
# Usage: native-arrows.sh takeover|restore
set -euo pipefail

ID="dinamic-win11-tiling"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
STATE_DIR="$STATE_HOME/$ID"
STATE_FILE="$STATE_DIR/native-arrow-shortcuts.tsv"

# Native KWin actions bound by default to the same key sequences as the
# script. The friendly names are part of KGlobalAccel's actionId lookup.
NATIVE_ACTIONS=(
    "Window Quick Tile Left"
    "Window Quick Tile Right"
    "Window Quick Tile Top"
    "Window Quick Tile Bottom"
    "Window to Previous Screen"
    "Window to Next Screen"
)

usage() {
    echo "Uso: $0 takeover|restore" >&2
}

die() {
    echo "native-arrows: $*" >&2
    exit 1
}

need_gdbus() {
    if ! command -v gdbus >/dev/null 2>&1; then
        die "falta gdbus (GLib); no se pueden liberar/restaurar los atajos nativos."
    fi
}

action_id_for() {
    local name="$1"
    printf "['kwin', '%s', 'KWin', '%s']" "$name" "$name"
}

gdbus_call() {
    local method="$1"
    shift
    gdbus call --session \
        --dest org.kde.kglobalaccel \
        --object-path /kglobalaccel \
        --method "org.kde.KGlobalAccel.$method" \
        "$@"
}

# Current active keys of a native action as a GVariant value for a(ai),
# e.g. [([285212690, 0, 0, 0],)] or [] when the action has no shortcut.
query_keys() {
    local name="$1"
    local id raw
    id="$(action_id_for "$name")"
    raw="$(gdbus_call shortcutKeys "$id" 2>/dev/null)" \
        || die "no se pudo consultar el atajo nativo «$name» (¿KWin activo?)"
    if [[ "$raw" == *"@a(ai) []"* ]]; then
        printf '[]'
    else
        raw="${raw#\(}"
        raw="${raw%,)}"
        printf '%s' "$raw"
    fi
}

set_keys() {
    local name="$1"
    local keys="$2"
    local id
    id="$(action_id_for "$name")"
    gdbus_call setForeignShortcutKeys "$id" "$keys" >/dev/null
}

lookup_backup() {
    local name="$1"
    [[ -f "$STATE_FILE" ]] || return 1
    local action keys
    while IFS=$'\t' read -r action keys; do
        if [[ "$action" == "$name" ]]; then
            printf '%s' "$keys"
            return 0
        fi
    done < "$STATE_FILE"
    return 1
}

takeover() {
    need_gdbus
    mkdir -p "$STATE_DIR"
    local tmp="$STATE_FILE.tmp.$$"
    : > "$tmp"
    if [[ -f "$STATE_FILE" ]]; then
        cat "$STATE_FILE" >> "$tmp"
    fi

    local name existing keys after
    for name in "${NATIVE_ACTIONS[@]}"; do
        if ! existing="$(lookup_backup "$name")"; then
            keys="$(query_keys "$name")"
            printf '%s\t%s\n' "$name" "$keys" >> "$tmp"
        fi
        if ! set_keys "$name" "[]" 2>/dev/null; then
            rm -f "$tmp"
            die "no se pudo liberar el atajo nativo «$name»."
        fi
        after="$(query_keys "$name")"
        if [[ "$after" != "[]" ]]; then
            rm -f "$tmp"
            die "el atajo nativo «$name» no quedó libre (sigue: $after)."
        fi
    done

    mv "$tmp" "$STATE_FILE"
    echo "Atajos nativos en conflicto liberados (respaldo en $STATE_FILE)."
}

restore() {
    need_gdbus
    if [[ ! -f "$STATE_FILE" ]]; then
        echo "No hay atajos nativos liberados por $ID que restaurar."
        return 0
    fi

    local tmp="$STATE_FILE.tmp.$$"
    : > "$tmp"
    local probe
    probe="$(action_id_for "${NATIVE_ACTIONS[0]}")"
    gdbus_call shortcutKeys "$probe" >/dev/null 2>&1 \
        || die "KGlobalAccel no responde; se conserva el respaldo en $STATE_FILE."
    local failed=0
    local action keys current attempt
    while IFS=$'\t' read -r action keys; do
        [[ -n "$action" ]] || continue
        if [[ -z "$keys" || "$keys" == "[]" ]]; then
            continue
        fi
        local ok=0
        for ((attempt = 1; attempt <= 50; attempt++)); do
            if set_keys "$action" "$keys" 2>/dev/null; then
                current="$(query_keys "$action" 2>/dev/null || true)"
                if [[ "$current" == "$keys" ]]; then
                    ok=1
                    break
                fi
            fi
            sleep 0.2
        done
        if [[ "$ok" -eq 1 ]]; then
            echo "Atajo nativo restaurado: $action"
        else
            echo "native-arrows: no se pudo restaurar «$action»; se reintentará en la próxima ejecución." >&2
            printf '%s\t%s\n' "$action" "$keys" >> "$tmp"
            failed=1
        fi
    done < "$STATE_FILE"

    if [[ "$failed" -eq 0 ]]; then
        rm -f "$STATE_FILE" "$tmp"
        rmdir "$STATE_DIR" 2>/dev/null || true
        echo "Atajos nativos restaurados."
    else
        mv "$tmp" "$STATE_FILE"
        return 1
    fi
}

case "${1:-}" in
    takeover) takeover ;;
    restore) restore ;;
    *)
        usage
        exit 2
        ;;
esac
