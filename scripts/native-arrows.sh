#!/usr/bin/env bash
# Manage the KWin shortcuts involved in the tiling script:
# - free or restore the native KWin shortcuts that clash with Super+arrow
#   transitions and Super+Shift+arrow tiling resize;
# - clear stale KGlobalAccel entries of the script's own actions so they are
#   registered fresh with their declared sequences;
# - unload the script and auto-restore the native shortcuts when the plugin
#   is removed or disabled outside uninstall.sh.
#
# Usage: native-arrows.sh takeover|restore|reset-script|reset-legacy|unload-script|auto-restore
set -euo pipefail

ID="dinamic-win11-tiling"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
STATE_DIR="$STATE_HOME/$ID"
STATE_FILE="$STATE_DIR/native-arrow-shortcuts.tsv"
DEST="$DATA_HOME/kwin/scripts/$ID"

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

# Action names declared by contents/ui/main.qml. Used to clear stale entries
# even if they are not present in kglobalshortcutsrc yet.
SCRIPT_ACTIONS=(
    "Dinamic Win11 Tiling: Show snap layouts"
    "Dinamic Win11 Tiling: Move window ←"
    "Dinamic Win11 Tiling: Move window ↑"
    "Dinamic Win11 Tiling: Move window →"
    "Dinamic Win11 Tiling: Move window ↓"
    "Dinamic Win11 Tiling: Resize window ←"
    "Dinamic Win11 Tiling: Resize window ↑"
    "Dinamic Win11 Tiling: Resize window →"
    "Dinamic Win11 Tiling: Resize window ↓"
    "Dinamic Win11 Tiling: Picker Left"
    "Dinamic Win11 Tiling: Picker Right"
    "Dinamic Win11 Tiling: Picker Up"
    "Dinamic Win11 Tiling: Picker Down"
    "Dinamic Win11 Tiling: Picker Tab"
    "Dinamic Win11 Tiling: Picker Return"
    "Dinamic Win11 Tiling: Picker Space"
    "Dinamic Win11 Tiling: Picker 1"
    "Dinamic Win11 Tiling: Picker 2"
    "Dinamic Win11 Tiling: Picker 3"
    "Dinamic Win11 Tiling: Picker 4"
    "Dinamic Win11 Tiling: Picker 5"
    "Dinamic Win11 Tiling: Picker 6"
    "Dinamic Win11 Tiling: Picker 7"
    "Dinamic Win11 Tiling: Assist 1"
    "Dinamic Win11 Tiling: Assist 2"
    "Dinamic Win11 Tiling: Assist 3"
    "Dinamic Win11 Tiling: Assist 4"
    "Dinamic Win11 Tiling: Assist 5"
    "Dinamic Win11 Tiling: Assist 6"
    "Dinamic Win11 Tiling: Close overlay"
)

# Prefix of the actions owned by the legacy win11-snap-overlay plugin. They
# share the "kwin" component with the script's own actions and with native
# KWin shortcuts.
LEGACY_ACTION_PREFIX="Windows 11 Snap Overlay:"

usage() {
    echo "Uso: $0 takeover|restore|reset-script|reset-legacy|unload-script|auto-restore" >&2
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

# All action names that belong to the script: known manifest plus any legacy
# entries still present in kglobalshortcutsrc or in KGlobalAccel's registry.
list_script_actions() {
    printf '%s\n' "${SCRIPT_ACTIONS[@]}"
    if [[ -f "$CONFIG_HOME/kglobalshortcutsrc" ]]; then
        awk '
            BEGIN { in_kwin = 0 }
            /^\[/ { in_kwin = ($0 == "[kwin]"); next }
            in_kwin && index($0, "Dinamic Win11 Tiling:") == 1 {
                sub(/=.*/, "")
                print
            }
        ' "$CONFIG_HOME/kglobalshortcutsrc"
    fi
    if command -v gdbus >/dev/null 2>&1; then
        gdbus_call allActionsForComponent "['kwin','','','']" 2>/dev/null \
            | grep -o "Dinamic Win11 Tiling: [^']*" || true
    fi
}

# Remove the script's actions from KGlobalAccel. A non-fresh action keeps its
# persisted keys under Autoloading even if ShortcutHandler declares another
# sequence; unregistering makes the next registration fresh so the declared
# sequence is applied.
reset_script() {
    need_gdbus
    local tmp count=0 failed=0
    tmp="$(mktemp "${TMPDIR:-/tmp}/dinamic-script-actions.XXXXXX")"
    list_script_actions | LC_ALL=C sort -u > "$tmp"
    local action result
    while IFS= read -r action; do
        [[ -n "$action" ]] || continue
        if result="$(gdbus_call unregister "kwin" "$action" 2>/dev/null)"; then
            if [[ "$result" == "(true,)" ]]; then
                count=$((count + 1))
            fi
        else
            failed=1
        fi
    done < "$tmp"
    rm -f "$tmp"
    if [[ "$failed" -eq 1 ]]; then
        die "no se pudieron limpiar las acciones del script en KGlobalAccel."
    fi
    echo "Acciones previas del script limpiadas en KGlobalAccel: $count."
}

# Release the legacy win11-snap-overlay actions from KGlobalAccel. They live
# under the "kwin" component, and with Autoloading their persisted keys (Esc,
# Return, arrows, digits, Meta+Z...) keep being grabbed even after the old
# plugin is disabled, swallowing the picker's own shortcuts. Neutralizing the
# persisted keys first (so a KWin restart cannot reload them) and unregistering
# the live actions leaves them inert.
reset_legacy() {
    need_gdbus
    local raw live_actions action id result count=0 failed=0
    raw="$(gdbus_call allActionsForComponent "['kwin','','','']" 2>/dev/null)" || failed=1
    live_actions="$(printf '%s' "$raw" | grep -o "$LEGACY_ACTION_PREFIX [^']*" | LC_ALL=C sort -u || true)"
    if [[ -z "$live_actions" ]]; then
        [[ "$failed" -eq 1 ]] && die "no se pudo consultar KGlobalAccel para limpiar las acciones heredadas."
        echo "Sin acciones heredadas de Windows 11 Snap Overlay en KGlobalAccel."
        return 0
    fi
    while IFS= read -r action; do
        [[ -n "$action" ]] || continue
        id="$(action_id_for "$action")"
        if ! gdbus_call setForeignShortcutKeys "$id" "[]" >/dev/null 2>&1; then
            failed=1
        fi
        if result="$(gdbus_call unregister "kwin" "$action" 2>/dev/null)"; then
            [[ "$result" == "(true,)" ]] && count=$((count + 1))
        else
            failed=1
        fi
    done <<< "$live_actions"
    if [[ "$failed" -eq 1 ]]; then
        die "no se pudieron limpiar todas las acciones heredadas de Windows 11 Snap Overlay."
    fi
    echo "Acciones heredadas de Windows 11 Snap Overlay limpiadas: $count."
}

# Ask KWin to unload the script and wait until isScriptLoaded reports false.
unload_kwin_script() {
    command -v gdbus >/dev/null 2>&1 || return 0
    gdbus call --session --dest org.kde.KWin --object-path /Scripting \
        --method org.kde.kwin.Scripting.isScriptLoaded "$ID" >/dev/null 2>&1 || return 0
    gdbus call --session --dest org.kde.KWin --object-path /Scripting \
        --method org.kde.kwin.Scripting.unloadScript "$ID" >/dev/null 2>&1 || true
    local attempt raw
    for ((attempt = 1; attempt <= 30; attempt++)); do
        raw="$(gdbus call --session --dest org.kde.KWin --object-path /Scripting \
            --method org.kde.kwin.Scripting.isScriptLoaded "$ID" 2>/dev/null || true)"
        if [[ "$raw" == "(false,)" ]]; then
            return 0
        fi
        sleep 0.1
    done
    return 1
}

enabled_value() {
    local value=""
    if command -v kreadconfig6 >/dev/null 2>&1; then
        value="$(kreadconfig6 --file "$CONFIG_HOME/kwinrc" --group Plugins \
            --key "${ID}Enabled" --default "" 2>/dev/null || true)"
    fi
    if [[ -z "$value" && -f "$CONFIG_HOME/kwinrc" ]]; then
        value="$(awk -v key="${ID}Enabled" '
            /^\[/ { in_plugins = ($0 == "[Plugins]"); next }
            in_plugins && index($0, key "=") == 1 { print substr($0, length(key) + 2); exit }
        ' "$CONFIG_HOME/kwinrc")"
    fi
    printf '%s' "$value"
}

auto_restore() {
    [[ -f "$STATE_FILE" ]] || return 0
    local settle="${DINAMIC_RESTORE_SETTLE:-1}"
    local need=0
    if [[ ! -f "$DEST/metadata.json" || ! -f "$DEST/contents/ui/main.qml" ]]; then
        need=1
    elif [[ "$(enabled_value)" == "false" ]]; then
        need=1
    fi
    [[ "$need" -eq 1 ]] || return 0

    if [[ "$settle" != "0" ]]; then
        sleep "$settle"
    fi
    need=0
    if [[ ! -f "$DEST/metadata.json" || ! -f "$DEST/contents/ui/main.qml" ]]; then
        need=1
    fi
    if [[ "$(enabled_value)" == "false" ]]; then
        need=1
    fi
    [[ "$need" -eq 1 ]] || return 0

    unload_kwin_script || true
    reset_script || true
    if [[ ! -f "$DEST/metadata.json" || ! -f "$DEST/contents/ui/main.qml" ]]; then
        if command -v kwriteconfig6 >/dev/null 2>&1; then
            kwriteconfig6 --file "$CONFIG_HOME/kwinrc" --group Plugins \
                --key "${ID}Enabled" false
        fi
    fi
    restore
}

case "${1:-}" in
    takeover) takeover ;;
    restore) restore ;;
    reset-script) reset_script ;;
    reset-legacy) reset_legacy ;;
    unload-script) unload_kwin_script || die "KWin no descargó $ID a tiempo." ;;
    auto-restore) auto_restore ;;
    *)
        usage
        exit 2
        ;;
esac
