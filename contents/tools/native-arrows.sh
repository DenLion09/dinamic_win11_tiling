#!/usr/bin/env bash
# Manage the KWin shortcuts involved in the tiling script:
# - free or restore the native KWin shortcuts that clash with Super+arrow
#   transitions and Super+Shift+arrow tiling resize;
# - clear stale KGlobalAccel entries of the script's own actions so they are
#   registered fresh with their declared sequences;
# - unload/reload the script and auto-restore the native shortcuts when the
#   plugin is removed or disabled outside uninstall.sh.
#
# This helper ships inside the KWin package (contents/tools) so a KDE Store
# installation works without the repository.
#
# Usage: native-arrows.sh takeover|restore|reset-script|reset-legacy|unload-script|start-script|auto-restore
set -euo pipefail
umask 077

ID="dinamic-win11-tiling"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
STATE_DIR="$STATE_HOME/$ID"
STATE_INI="$STATE_DIR/native-arrow-shortcuts.ini"
STATE_TSV="$STATE_DIR/native-arrow-shortcuts.tsv"
BOOTSTRAP_MARKER="$STATE_DIR/bootstrap.ini"
DEST="$DATA_HOME/kwin/scripts/$ID"
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Temporary files created while rewriting state files. They are registered
# here and removed on any exit (success, failure or signal) so an interrupted
# run never leaves .XXXXXX files next to user state.
TMP_FILES=()
TMP_FILE=""

cleanup_temps() {
    local file
    if [[ ${#TMP_FILES[@]} -gt 0 ]]; then
        for file in "${TMP_FILES[@]}"; do
            rm -f -- "$file"
        done
    fi
    TMP_FILES=()
}
trap cleanup_temps EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

new_temp() {
    local template="$1" tmp
    tmp="$(mktemp "$template")"
    TMP_FILES+=("$tmp")
    TMP_FILE="$tmp"
}

preserve_mode() {
    local source="$1" target="$2" mode=""
    [[ -e "$source" ]] || return 0
    if ! chmod --reference="$source" -- "$target" 2>/dev/null; then
        mode="$(stat -c '%a' -- "$source" 2>/dev/null || true)"
        if [[ -n "$mode" ]]; then
            chmod "$mode" -- "$target" 2>/dev/null || true
        fi
    fi
}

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
    echo "Uso: $0 takeover|restore|reset-script|reset-legacy|unload-script|start-script|auto-restore" >&2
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

# Read a key from a KConfig/QSettings INI file. QtCore.Settings (used by QML)
# quotes values containing ':' or ';' and escapes spaces in keys as %20; the
# state keys below use underscores so both readers agree.
ini_get() {
    local file="$1" group="$2" key="$3" value=""
    [[ -f "$file" ]] || return 0
    if command -v kreadconfig6 >/dev/null 2>&1; then
        value="$(kreadconfig6 --file "$file" --group "$group" --key "$key" --default "" 2>/dev/null || true)"
    else
        value="$(awk -v g="[$group]" -v k="$key=" '
            /^\[/ { in_g = ($0 == g); next }
            in_g && index($0, k) == 1 { print substr($0, length(k) + 1); exit }
        ' "$file" 2>/dev/null || true)"
    fi
    value="${value#\"}"
    value="${value%\"}"
    printf '%s' "$value"
}

# True when the key exists, even if its value is empty (an action that had no
# shortcut when it was taken over).
ini_has_key() {
    local file="$1" group="$2" key="$3" sentinel="__DINAMIC_MISSING__" value=""
    [[ -f "$file" ]] || return 1
    if command -v kreadconfig6 >/dev/null 2>&1; then
        value="$(kreadconfig6 --file "$file" --group "$group" --key "$key" --default "$sentinel" 2>/dev/null || true)"
        [[ "$value" != "$sentinel" ]]
        return
    fi
    awk -v g="[$group]" -v k="$key=" '
        /^\[/ { in_g = ($0 == g); next }
        in_g && index($0, k) == 1 { found = 1; exit }
        END { exit(found ? 0 : 1) }
    ' "$file" 2>/dev/null
}

ini_delete() {
    local file="$1" group="$2" key="$3"
    [[ -f "$file" ]] || return 0
    if command -v kwriteconfig6 >/dev/null 2>&1; then
        kwriteconfig6 --file "$file" --group "$group" --key "$key" --delete
    else
        local tmp
        new_temp "${file}.XXXXXX"
        tmp="$TMP_FILE"
        awk -v g="[$group]" -v k="$key=" '
            /^\[/ { in_g = ($0 == g); print; next }
            in_g && index($0, k) == 1 { next }
            { print }
        ' "$file" > "$tmp"
        preserve_mode "$file" "$tmp"
        mv -f -- "$tmp" "$file"
    fi
}

# KConfig-safe key for a native action name (spaces would be %-escaped by
# QtCore.Settings and would not match KConfig's raw lookup).
slug_for() {
    printf '%s' "$1" | tr ' ' '_'
}

ini_set() {
    local file="$1" group="$2" key="$3" value="$4"
    mkdir -p "$(dirname "$file")"
    if ! command -v kwriteconfig6 >/dev/null 2>&1; then
        die "falta kwriteconfig6 (kde-cli-tools); no se puede guardar $file."
    fi
    kwriteconfig6 --file "$file" --group "$group" --key "$key" "$value"
}

# Convert a KGlobalAccel a(ai) GVariant literal (as printed by gdbus, without
# the outer reply parentheses) to the INI value format "a:b:c:d;e:f:g:h".
gvariant_to_ini() {
    local raw="${1:-}"
    case "$raw" in
        ""|"[]"|"@a(ai) []") return 0 ;;
    esac
    local nums=() i out="" seq
    mapfile -t nums < <(printf '%s' "$raw" | grep -oE '[0-9]+' || true)
    for ((i = 0; i + 3 < ${#nums[@]}; i += 4)); do
        seq="${nums[i]}:${nums[i + 1]}:${nums[i + 2]}:${nums[i + 3]}"
        out="${out:+$out;}$seq"
    done
    printf '%s' "$out"
}

# Inverse of gvariant_to_ini: build a GVariant literal accepted by gdbus for
# KGlobalAccel.setForeignShortcutKeys (a(ai)).
ini_to_gvariant() {
    local value="${1:-}"
    [[ -n "$value" ]] || { printf '[]'; return 0; }
    local out="" seq a b c d
    local IFS=';'
    for seq in $value; do
        [[ -n "$seq" ]] || continue
        IFS=':' read -r a b c d <<< "$seq"
        out="${out:+$out, }([$a, $b, $c, $d],)"
    done
    if [[ -z "$out" ]]; then
        printf '[]'
    else
        printf '[%s]' "$out"
    fi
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

# Previous key sequences of a native action as a GVariant literal. The legacy
# TSV backup (kept for installations created before the store packaging) takes
# precedence when present.
lookup_legacy() {
    local name="$1"
    [[ -f "$STATE_TSV" ]] || return 1
    local action keys
    while IFS=$'\t' read -r action keys; do
        if [[ "$action" == "$name" ]]; then
            printf '%s' "$keys"
            return 0
        fi
    done < "$STATE_TSV"
    return 1
}

legacy_has_action() {
    local name="$1"
    [[ -f "$STATE_TSV" ]] || return 1
    awk -F '\t' -v n="$name" '$1 == n { found = 1; exit } END { exit(found ? 0 : 1) }' "$STATE_TSV"
}

lookup_ini_csv() {
    local name="$1" value
    [[ -f "$STATE_INI" ]] || return 1
    value="$(ini_get "$STATE_INI" "native-shortcuts" "$(slug_for "$name")")"
    [[ -n "$value" ]] || return 1
    printf '%s' "$value"
}

lookup_backup_gvariant() {
    local name="$1" keys csv
    if keys="$(lookup_legacy "$name")" && [[ -n "$keys" && "$keys" != "[]" ]]; then
        printf '%s' "$keys"
        return 0
    fi
    if csv="$(lookup_ini_csv "$name")"; then
        keys="$(ini_to_gvariant "$csv")"
        if [[ -n "$keys" && "$keys" != "[]" ]]; then
            printf '%s' "$keys"
            return 0
        fi
    fi
    return 1
}

takeover() {
    need_gdbus
    mkdir -p "$STATE_DIR"
    local name slug keys csv after
    for name in "${NATIVE_ACTIONS[@]}"; do
        slug="$(slug_for "$name")"
        if ! ini_has_key "$STATE_INI" "native-shortcuts" "$slug" \
                && ! legacy_has_action "$name"; then
            keys="$(query_keys "$name")"
            csv="$(gvariant_to_ini "$keys")"
            ini_set "$STATE_INI" "native-shortcuts" "$slug" "$csv"
        fi
        if ! set_keys "$name" "[]" 2>/dev/null; then
            die "no se pudo liberar el atajo nativo «$name»."
        fi
        after="$(query_keys "$name")"
        if [[ "$after" != "[]" ]]; then
            die "el atajo nativo «$name» no quedó libre (sigue: $after)."
        fi
    done
    echo "Atajos nativos en conflicto liberados (respaldo en $STATE_INI)."
}

restore() {
    need_gdbus
    if [[ ! -f "$STATE_TSV" && ! -f "$STATE_INI" ]]; then
        rm -f "$BOOTSTRAP_MARKER"
        echo "No hay atajos nativos liberados por $ID que restaurar."
        return 0
    fi

    local probe
    probe="$(action_id_for "${NATIVE_ACTIONS[0]}")"
    gdbus_call shortcutKeys "$probe" >/dev/null 2>&1 \
        || die "KGlobalAccel no responde; se conserva el respaldo en $STATE_DIR."
    local failed=0
    local -a failed_names=()
    local -a pending_names=()
    local -a pending_keys=()
    local name keys
    for name in "${NATIVE_ACTIONS[@]}"; do
        keys="$(lookup_backup_gvariant "$name" || true)"
        if [[ -z "$keys" || "$keys" == "[]" ]]; then
            if ini_has_key "$STATE_INI" "native-shortcuts" "$(slug_for "$name")"; then
                ini_delete "$STATE_INI" "native-shortcuts" "$(slug_for "$name")"
            fi
            continue
        fi
        pending_names+=("$name")
        pending_keys+=("$keys")
        set_keys "$name" "$keys" 2>/dev/null || true
    done

    # Verify all pending actions inside one bounded window (50 x 0.2 s = 10 s
    # total) instead of retrying up to 50 times per action (up to 60 s).
    # Attempts/interval can be lowered for tests via the environment.
    local attempt interval max_attempts
    max_attempts="${DINAMIC_RESTORE_ATTEMPTS:-50}"
    interval="${DINAMIC_RESTORE_INTERVAL:-0.2}"
    local i current
    local -a next_names next_keys
    if [[ ${#pending_names[@]} -gt 0 ]]; then
        for ((attempt = 1; attempt <= max_attempts; attempt++)); do
            [[ ${#pending_names[@]} -gt 0 ]] || break
            next_names=()
            next_keys=()
            for ((i = 0; i < ${#pending_names[@]}; i++)); do
                name="${pending_names[i]}"
                keys="${pending_keys[i]}"
                current="$(query_keys "$name" 2>/dev/null || true)"
                if [[ "$current" == "$keys" ]]; then
                    echo "Atajo nativo restaurado: $name"
                    if ini_has_key "$STATE_INI" "native-shortcuts" "$(slug_for "$name")"; then
                        ini_delete "$STATE_INI" "native-shortcuts" "$(slug_for "$name")"
                    fi
                else
                    next_names+=("$name")
                    next_keys+=("$keys")
                fi
            done
            if [[ ${#next_names[@]} -gt 0 ]]; then
                pending_names=("${next_names[@]}")
                pending_keys=("${next_keys[@]}")
            else
                pending_names=()
                pending_keys=()
            fi
            if [[ ${#pending_names[@]} -eq 0 ]]; then
                break
            fi
            if [[ "$attempt" -lt "$max_attempts" ]]; then
                for ((i = 0; i < ${#pending_names[@]}; i++)); do
                    set_keys "${pending_names[i]}" "${pending_keys[i]}" 2>/dev/null || true
                done
                sleep "$interval"
            fi
        done
    fi
    if [[ ${#pending_names[@]} -gt 0 ]]; then
        for name in "${pending_names[@]}"; do
            echo "native-arrows: no se pudo restaurar «$name»; se reintentará en la próxima ejecución." >&2
            failed=1
            failed_names+=("$name")
        done
    fi

    if [[ -f "$STATE_TSV" ]]; then
        if [[ ${#failed_names[@]} -eq 0 ]]; then
            rm -f "$STATE_TSV"
        else
            local tmp action legacy_keys keep failed_name
            new_temp "${STATE_TSV}.XXXXXX"
            tmp="$TMP_FILE"
            while IFS=$'\t' read -r action legacy_keys; do
                keep=0
                for failed_name in "${failed_names[@]}"; do
                    if [[ "$action" == "$failed_name" ]]; then
                        keep=1
                        break
                    fi
                done
                if [[ "$keep" -eq 1 ]]; then
                    printf '%s\t%s\n' "$action" "$legacy_keys" >> "$tmp"
                fi
            done < "$STATE_TSV"
            preserve_mode "$STATE_TSV" "$tmp"
            mv -f -- "$tmp" "$STATE_TSV"
        fi
    fi

    if [[ "$failed" -eq 0 ]]; then
        rm -f "$STATE_INI" "$STATE_TSV" "$BOOTSTRAP_MARKER"
        rmdir "$STATE_DIR" 2>/dev/null || true
        echo "Atajos nativos restaurados."
    else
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
    new_temp "${TMPDIR:-/tmp}/dinamic-script-actions.XXXXXX"
    tmp="$TMP_FILE"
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

# Ask KWin to load every enabled script again.
start_kwin_script() {
    command -v gdbus >/dev/null 2>&1 || return 0
    gdbus call --session --dest org.kde.KWin --object-path /Scripting \
        --method org.kde.kwin.Scripting.start >/dev/null 2>&1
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
    if [[ ! -f "$STATE_TSV" && ! -f "$STATE_INI" && ! -f "$BOOTSTRAP_MARKER" ]]; then
        return 0
    fi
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
    if restore; then
        if [[ -f "$SELF_DIR/restore-watch.sh" ]]; then
            bash "$SELF_DIR/restore-watch.sh" remove || true
        fi
    fi
}

case "${1:-}" in
    takeover) takeover ;;
    restore) restore ;;
    reset-script) reset_script ;;
    reset-legacy) reset_legacy ;;
    unload-script) unload_kwin_script || die "KWin no descargó $ID a tiempo." ;;
    start-script) start_kwin_script || die "KWin no pudo recargar los scripts habilitados." ;;
    auto-restore) auto_restore ;;
    *)
        usage
        exit 2
        ;;
esac
