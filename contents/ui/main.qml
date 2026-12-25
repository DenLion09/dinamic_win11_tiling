// Dinamic Win11 Tiling for KWin 6 / Plasma 6 (Wayland).
//
// One overlay (PlasmaCore.Dialog) plus assist overlays, driven by an
// explicit UI state machine (`uiState` + `dispatch(event, payload)`):
//
//   IDLE -> HOVER_PENDING -> PICKER_HOVER
//   IDLE -> PICKER_SHORTCUT
//   IDLE -> DRAG_RETRACTED -> DRAG_PEEKING -> DRAG_FULL
//   PICKER_* / DRAG_FULL -> POST_SNAP -> ASSIST or IDLE (KRunner)
//
// Snap decisions (free / swap / block swap / evict) and the post-snap
// decision are pure functions in ../code/logic.js.
import QtQuick
import QtQuick.Window as QuickWindow
import QtCore
import org.kde.kwin
import org.kde.plasma.core as PlasmaCore
import org.kde.kirigami as Kirigami
import "../code/logic.js" as Logic

PlasmaCore.Dialog {
    id: root

    visible: pickerVisible || dragVisible
    type: PlasmaCore.Dialog.OnScreenDisplay
    location: PlasmaCore.Types.Desktop
    flags: Qt.BypassWindowManagerHint | Qt.FramelessWindowHint
    hideOnWindowDeactivate: false
    // Plasma 6.3 maps outputOnly=true to Qt::WindowTransparentForInput on
    // Wayland: the picker would draw but every click would pass through to
    // the window underneath. The selector must receive mouse clicks.
    outputOnly: false

    // ------------------------------------------------------------------
    // Configuration (kwinrc, via KWin.readConfig)
    // ------------------------------------------------------------------
    property int configRevision: 0

    function readSetting(key, fallback) {
        configRevision
        return KWin.readConfig(key, fallback)
    }

    readonly property bool hoverEnabled: Logic.boolValue(readSetting("hoverEnabled", true), true)
    readonly property int hoverDelay: Logic.clampNumber(readSetting("hoverDelay", 600), 600, 200, 2000)
    readonly property bool dragTopEnabled: Logic.boolValue(readSetting("dragTopEnabled", true), true)
    readonly property int activationDistance: Logic.clampNumber(readSetting("activationDistance", 150), 150, 80, 400)
    readonly property bool snapAssist: Logic.boolValue(readSetting("snapAssist", true), true)
    readonly property int snapGap: Logic.clampNumber(readSetting("snapGap", 0), 0, 0, 32)
    readonly property int assistZonePadding: Logic.clampNumber(readSetting("assistZonePadding", 6), 6, 0, 24)
    readonly property bool finderOnAlone: Logic.boolValue(readSetting("finderOnAlone", true), true)
    readonly property int pickerColumns: Logic.clampNumber(readSetting("pickerColumns", 4), 4, 1, 7)
    readonly property int resizeStep: Logic.clampNumber(readSetting("resizeStep", 5), 5, 1, 50)
    readonly property bool mouseResizeEnabled: Logic.boolValue(readSetting("mouseResizeEnabled", true), true)
    readonly property bool animationsEnabled: Logic.boolValue(readSetting("animationsEnabled", true), true)
    readonly property bool debugLog: Logic.boolValue(readSetting("debugLog", false), false)
    // Smooth geometry transitions (section 6.7): base 150 ms scaled by KDE's
    // global AnimationDurationFactor (kwinrc [KDE]), capped at 600 ms.
    // KWin.readConfig only reads the Script-<id> group, so the global factor
    // is read through a QtCore.Settings object and cached until reload.
    property real kdeAnimationFactor: 1.0
    readonly property int geometryAnimationDuration: Logic.animationDuration(
        animationsEnabled, kdeAnimationFactor)

    function reloadKdeAnimationFactor() {
        kdeAnimationSettings.sync()
        kdeAnimationFactor = Logic.animationFactor(
            kdeAnimationSettings.value("AnimationDurationFactor", 1.0))
    }

    function log(message) {
        if (debugLog) {
            console.info("[dinamic-win11-tiling] " + message)
        }
    }

    function warn(message) {
        console.warn("[dinamic-win11-tiling] " + message)
    }

    // Invalidates the cached hover candidate after window, geometry or
    // environment changes (section 6.8).
    function invalidateHoverPoll() {
        hoverPollDirty = true
    }

    // ------------------------------------------------------------------
    // Packaged bootstrap (sections 2 and 9.3)
    //
    // A KDE Store installation only drops the package under
    // ~/.local/share/kwin/scripts; it cannot run scripts/install.sh. On the
    // first load main.qml frees the six conflicting native shortcuts through
    // KGlobalAccel's D-Bus API, records their previous values in
    // native-arrow-shortcuts.ini and triggers the bundled restore-watch.sh
    // once through an ephemeral systemd user unit. ShortcutHandlers are only
    // instantiated once that takeover ends (shortcutsReady), so they register
    // fresh without colliding with the native actions.
    // ------------------------------------------------------------------
    readonly property string scriptId: "dinamic-win11-tiling"
    readonly property var nativeActions: [
        "Window Quick Tile Left",
        "Window Quick Tile Right",
        "Window Quick Tile Top",
        "Window Quick Tile Bottom",
        "Window to Previous Screen",
        "Window to Next Screen"
    ]
    property bool shortcutsReady: false
    property int bootstrapIndex: 0
    property string currentNativeAction: ""
    property list<string> currentActionId: []
    property list<int> clearShortcuts: []
    property bool bootstrapError: false
    property bool bootstrapFinished: false
    property int bootstrapAttempt: 0
    property string bootstrapRetryStage: ""
    property bool watcherAttempted: false
    readonly property int bootstrapMaxRetries: 2
    readonly property string watcherToolVar: "DINAMIC_WIN11_TILING_TOOL"

    function urlToPath(url) {
        var text = String(url)
        if (text.indexOf("file://") === 0) {
            text = text.substring(7)
            try {
                text = decodeURIComponent(text)
            } catch (e) {
            }
        }
        return text
    }

    function joinUrl(base, suffix) {
        return String(base).replace(/\/+$/, "") + "/" + suffix
    }

    readonly property string stateBaseUrl: StandardPaths.writableLocation(StandardPaths.GenericStateLocation)
    readonly property string configBaseUrl: StandardPaths.writableLocation(StandardPaths.GenericConfigLocation)
    readonly property string dataBaseUrl: StandardPaths.writableLocation(StandardPaths.GenericDataLocation)
    readonly property string kwinrcUrl: joinUrl(configBaseUrl, "kwinrc")
    readonly property string stateDirUrl: joinUrl(stateBaseUrl, scriptId)
    readonly property string bootstrapIniUrl: stateDirUrl + "/bootstrap.ini"
    readonly property string backupIniUrl: stateDirUrl + "/native-arrow-shortcuts.ini"
    readonly property string watcherIniUrl: stateDirUrl + "/watcher.ini"
    readonly property string rememberedIniUrl: stateDirUrl + "/remembered-geometry.ini"
    readonly property string bootstrapUnitUrl: joinUrl(configBaseUrl, "systemd/user/" + scriptId + "-bootstrap.service")

    function nativeSlug(name) {
        return String(name).replace(/ /g, "_")
    }

    function sequencesToIni(sequences) {
        if (!sequences || !sequences.length)
            return ""
        var parts = []
        for (var i = 0; i < sequences.length; i++) {
            var seq = sequences[i]
            if (!seq || seq.length < 4)
                continue
            parts.push(seq[0] + ":" + seq[1] + ":" + seq[2] + ":" + seq[3])
        }
        return parts.join(";")
    }

    function startBootstrap() {
        bootstrapState.sync()
        var done = String(bootstrapState.value("done", "__missing__"))
        if (done === "true") {
            shortcutsReady = true
            log("bootstrap already done; shortcuts enabled")
            ensureWatcherInstall()
            return
        }
        log("starting packaged bootstrap")
        bootstrapIndex = 0
        bootstrapAttempt = 0
        bootstrapRetryStage = ""
        bootstrapError = false
        bootstrapFinished = false
        bootstrapTimeout.restart()
        queryNextNativeAction()
    }

    function queryNextNativeAction() {
        if (bootstrapFinished)
            return
        if (bootstrapIndex >= nativeActions.length) {
            completeBootstrap(true)
            return
        }
        currentNativeAction = nativeActions[bootstrapIndex]
        currentActionId = ["kwin", currentNativeAction, "KWin", currentNativeAction]
        bootstrapAttempt = 0
        bootstrapRetryStage = ""
        nativeKeysCall.call()
    }

    function onNativeKeys(reply) {
        if (bootstrapFinished)
            return
        var sequences = (reply && reply.length > 0 && reply[0]) ? reply[0] : []
        var slug = nativeSlug(currentNativeAction)
        var existing = String(backupState.value(slug, "__missing__"))
        if (existing === "__missing__"
                || (existing === "" && sequences.length > 0)) {
            backupState.setValue(slug, sequencesToIni(sequences))
            backupState.sync()
        }
        bootstrapAttempt = 0
        bootstrapRetryStage = ""
        nativeClearCall.call()
    }

    function retryNativeStep(stage) {
        if (bootstrapAttempt >= bootstrapMaxRetries)
            return false
        bootstrapAttempt += 1
        bootstrapRetryStage = stage
        warn("reintentando " + (stage === "clear" ? "liberar" : "consultar")
            + " el atajo nativo «" + currentNativeAction + "» ("
            + bootstrapAttempt + "/" + bootstrapMaxRetries + ")")
        bootstrapRetryTimer.restart()
        return true
    }

    function onNativeKeysFailed() {
        if (bootstrapFinished)
            return
        if (retryNativeStep("query"))
            return
        warn("no se pudo consultar el atajo nativo «" + currentNativeAction
            + "»; el aprovisionamiento queda incompleto.")
        bootstrapError = true
        advanceNativeAction()
    }

    function onNativeClearFinished() {
        if (bootstrapFinished)
            return
        advanceNativeAction()
    }

    function onNativeClearFailed() {
        if (bootstrapFinished)
            return
        if (retryNativeStep("clear"))
            return
        warn("no se pudo liberar el atajo nativo «" + currentNativeAction
            + "»; el aprovisionamiento queda incompleto.")
        bootstrapError = true
        advanceNativeAction()
    }

    function advanceNativeAction() {
        bootstrapIndex += 1
        queryNextNativeAction()
    }

    function completeBootstrap(success) {
        if (bootstrapFinished)
            return
        bootstrapFinished = true
        bootstrapRetryStage = ""
        if (bootstrapRetryTimer.running)
            bootstrapRetryTimer.stop()
        if (bootstrapTimeout.running)
            bootstrapTimeout.stop()
        if (success && !bootstrapError) {
            bootstrapState.setValue("done", "true")
            bootstrapState.setValue("mode", "takeover")
            bootstrapState.sync()
            shortcutsReady = true
            log("bootstrap complete; shortcuts enabled")
        } else {
            // Never register our shortcuts while any native arrow action may
            // still hold the same sequences: keep them disabled and retry on
            // the next load.
            shortcutsReady = false
            warn("el aprovisionamiento inicial quedó incompleto; los atajos del script siguen desactivados y se reintentará en la próxima carga.")
        }
        ensureWatcherInstall()
    }

    function watcherInstalled() {
        watcherState.sync()
        return String(watcherState.value("installed", "__missing__")) === "true"
    }

    // Install the restore watcher until watcher.ini confirms installed=true.
    // Before this fix a failed/unsupported first attempt was never retried.
    function ensureWatcherInstall() {
        if (watcherInstalled()) {
            log("restore watcher already installed")
            return
        }
        if (watcherAttempted)
            return
        watcherAttempted = true
        bootstrapState.setValue("watcher", "triggered")
        bootstrapState.sync()

        var toolPath = urlToPath(joinUrl(dataBaseUrl,
            "kwin/scripts/" + scriptId + "/contents/tools/restore-watch.sh"))
        var environment = Logic.systemdEnvAssignment(watcherToolVar, toolPath)
        var toolRef = Logic.systemdExecVarRef(watcherToolVar)
        if (!environment || !toolRef) {
            onWatcherUnavailable("la ruta del paquete contiene caracteres no soportados")
            return
        }
        bootstrapUnit.setValue("Description", "Install Dinamic Win11 Tiling shortcut restore watcher")
        bootstrapUnit.sync()
        bootstrapUnitService.setValue("Type", "oneshot")
        bootstrapUnitService.setValue("NoNewPrivileges", "yes")
        bootstrapUnitService.setValue("UMask", "0077")
        bootstrapUnitService.setValue("PrivateTmp", "yes")
        bootstrapUnitService.setValue("Environment", environment)
        bootstrapUnitService.setValue("ExecStart", "/bin/bash " + toolRef + " install")
        bootstrapUnitService.sync()
        systemdReloadCall.call()
    }

    function onSystemdReloadFinished() {
        systemdStartCall.call()
    }

    function onSystemdBootstrapFinished() {
        log("watcher bootstrap unit started")
        watcherVerifyTimer.restart()
    }

    function onWatcherUnavailable(reason) {
        warn("systemd de usuario no disponible (" + reason + "); el vigilante de restauración no se instaló y se reintentará en la próxima carga.")
        watcherState.setValue("installed", "unsupported")
        watcherState.sync()
    }

    // ------------------------------------------------------------------
    // Metrics and layout catalogue
    // ------------------------------------------------------------------
    readonly property int cardW: 132
    readonly property int cardH: 72
    readonly property int cardGap: 10
    readonly property int pad: 14
    readonly property int topGap: 10
    readonly property int peekH: 16
    readonly property int shadowClearance: 48
    readonly property int csdButtonH: 40

    readonly property var layouts: Logic.LAYOUTS
    readonly property var pickerGrid: {
        var cols = Math.max(1, Math.min(pickerColumns, layouts.length))
        return { cols: cols, rows: Math.ceil(layouts.length / cols) }
    }
    readonly property var dragGrid: Logic.cardGrid(layouts.length, screenArea.width, cardW, cardGap, 2 * pad + 24)
    readonly property var grid: pickerVisible ? pickerGrid : dragGrid
    readonly property int selectorW: grid.cols * cardW + (grid.cols - 1) * cardGap + 2 * pad
    readonly property int selectorH: grid.rows * cardH + (grid.rows - 1) * cardGap + 2 * pad

    readonly property var pickerKeys: [
        { key: "Left",   seq: "Left" },
        { key: "Right",  seq: "Right" },
        { key: "Up",     seq: "Up" },
        { key: "Down",   seq: "Down" },
        { key: "Tab",    seq: "Tab" },
        { key: "Return", seq: "Return" },
        { key: "Space",  seq: "Space" },
        { key: "1", seq: "1" }, { key: "2", seq: "2" }, { key: "3", seq: "3" },
        { key: "4", seq: "4" }, { key: "5", seq: "5" }, { key: "6", seq: "6" },
        { key: "7", seq: "7" }
    ]

    // Super+arrow directional transitions (section 6.1).
    readonly property var transitionKeys: [
        { key: "left",  seq: "Meta+Left",  label: "←" },
        { key: "right", seq: "Meta+Right", label: "→" },
        { key: "up",    seq: "Meta+Up",    label: "↑" },
        { key: "down",  seq: "Meta+Down",  label: "↓" }
    ]

    // Super+Shift+arrow tiling resize (section 6.5).
    readonly property var resizeKeys: [
        { key: "left",  seq: "Meta+Shift+Left",  label: "←" },
        { key: "right", seq: "Meta+Shift+Right", label: "→" },
        { key: "up",    seq: "Meta+Shift+Up",    label: "↑" },
        { key: "down",  seq: "Meta+Shift+Down",  label: "↓" }
    ]

    // ------------------------------------------------------------------
    // UI FSM state
    // ------------------------------------------------------------------
    property string uiState: "IDLE"
    readonly property bool pickerVisible: uiState === "PICKER_SHORTCUT" || uiState === "PICKER_HOVER"
    readonly property bool dragVisible: uiState === "DRAG_RETRACTED"
        || uiState === "DRAG_PEEKING" || uiState === "DRAG_FULL"
    readonly property bool assistOpen: uiState === "ASSIST"

    onPickerVisibleChanged: {
        if (pickerVisible) {
            Qt.callLater(function () { root.syncDialogSize() })
        }
    }

    // Screen geometry: `screenArea`/`screenGeometry` for the drag screen,
    // `activeArea` for the window whose picker is open.
    property rect screenArea: Qt.rect(0, 0, 1920, 1080)
    property rect screenGeometry: Qt.rect(0, 0, 1920, 1080)
    property rect activeArea: Qt.rect(0, 0, 1920, 1080)
    property var dragScreen: null
    property bool placeInstantly: false
    property int pickerX: 0
    property int pickerY: 0

    // Targets and selection.
    property var pickerWindow: null
    property var hoverWindow: null
    property var dragWindow: null
    property int highlightedLayout: -1
    property string highlightedZone: ""
    property var dimZonesByLayout: []

    // Window registry and pending geometry passes.
    property var knownWindows: []
    property var signalBindings: []
    property var pendingWrites: []
    property var geometryAnimations: []
    property var assignments: []
    // Per-window minFrameSize cache (SRS 6.8). Entries are invalidated on
    // window lifecycle/state changes and cleared at resize-session boundaries.
    property var minFrameCache: []

    // Last valid floating size per application (SRS R5/R6/R7): persists the
    // size so reopening a window after closing it snapped, maximized or
    // fullscreen uses the last normal floating size instead of the slot's.
    property var rememberedSizes: ({})
    property var rememberedQueue: []
    readonly property int rememberedApplyDelayTicks: 3
    readonly property int rememberedApplyTimeoutTicks: 40

    // Post-snap / Snap Assist context.
    property var lastSnap: null
    property var assistZones: []
    property var assistWindows: []
    property var assistPlaced: []
    property var assistExcluded: []
    property var assistScreen: null

    // Transient limit hint (section 6.5) and mouse tiling resize session
    // (section 6.6). Neither belongs to the UI FSM.
    property var limitHint: null
    readonly property bool limitHintVisible: limitHint !== null
    property var resizeSession: null
    readonly property bool resizeActive: resizeSession !== null

    // Hover poll cache (section 6.8): the 50 ms timer still ticks, but the
    // stackingOrder scan and button hit-test are skipped while cursor, state
    // and hoverEnabled are unchanged and no event invalidated the candidate.
    property var hoverPollX: null
    property var hoverPollY: null
    property string hoverPollState: ""
    property bool hoverPollEnabled: true
    property bool hoverPollDirty: true

    readonly property int assistCardW: 140
    readonly property int assistCardH: 100
    readonly property int assistCardGap: 10
    readonly property int assistCols: {
        if (assistZones.length === 0) return 1
        var w = assistZones[0].rect.width
        return Math.max(1, Math.min(Math.max(1, assistWindows.length),
            Math.floor((w + assistCardGap) / (assistCardW + assistCardGap))))
    }
    readonly property int assistRows: Math.max(1,
        Math.ceil(Math.max(1, assistWindows.length) / assistCols))

    // Full-screen zone preview for picker and drag.
    readonly property var previewZone: (pickerVisible || dragVisible)
        && highlightedLayout >= 0 && highlightedZone !== ""
        ? Logic.zoneOf(highlightedLayout, highlightedZone) : null
    readonly property rect previewRect: previewZone
        ? Logic.zoneRect(activeArea, previewZone, snapGap) : Qt.rect(0, 0, 0, 0)

    readonly property color dragPreviewFill: Qt.rgba(Kirigami.Theme.backgroundColor.r,
        Kirigami.Theme.backgroundColor.g, Kirigami.Theme.backgroundColor.b, 0.9)
    readonly property color assistZoneFill: Qt.rgba(Kirigami.Theme.backgroundColor.r,
        Kirigami.Theme.backgroundColor.g, Kirigami.Theme.backgroundColor.b, 0.9)
    readonly property color plasmaOverlayBorder: Qt.rgba(Kirigami.Theme.backgroundColor.r,
        Kirigami.Theme.backgroundColor.g, Kirigami.Theme.backgroundColor.b, 0.9)

    x: root.pickerVisible ? root.pickerX
       : root.screenArea.x + Math.floor((root.screenArea.width - width) / 2)
    y: root.pickerVisible ? root.pickerY
       : root.uiState === "DRAG_FULL" ? root.screenArea.y + root.topGap
       : root.uiState === "DRAG_PEEKING" ? root.screenArea.y - root.peekH
       : root.screenArea.y - height - root.shadowClearance

    Behavior on y {
        enabled: root.dragVisible && !root.placeInstantly && root.geometryAnimationDuration > 0
        NumberAnimation {
            duration: root.geometryAnimationDuration
            easing.type: Easing.OutCubic
        }
    }

    function syncDialogSize() {
        placeInstantly = true
        setWidth(selectorW)
        setHeight(selectorH)
        Qt.callLater(function () { root.placeInstantly = false })
    }

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------
    function connectSignal(obj, name, handler) {
        try {
            if (obj && obj[name] && obj[name].connect) {
                obj[name].connect(handler)
                signalBindings = signalBindings.concat([{ obj: obj, name: name, handler: handler }])
                return true
            }
        } catch (e) {
        }
        return false
    }

    function disconnectSignal(binding) {
        try {
            if (binding && binding.obj && binding.obj[binding.name]
                    && binding.obj[binding.name].disconnect) {
                binding.obj[binding.name].disconnect(binding.handler)
            }
        } catch (e) {
        }
    }

    function disconnectWindow(window) {
        if (!window || signalBindings.length === 0) return
        var keep = []
        for (var i = 0; i < signalBindings.length; i++) {
            var b = signalBindings[i]
            if (b.obj === window) {
                disconnectSignal(b)
            } else {
                keep.push(b)
            }
        }
        signalBindings = keep
    }

    function plainRect(r) {
        if (!r) return { x: 0, y: 0, width: 0, height: 0 }
        return { x: r.x, y: r.y, width: r.width, height: r.height }
    }

    function screenAt(pos) {
        var screens = Workspace.screens
        for (var i = 0; i < screens.length; i++) {
            var g = screens[i].geometry
            if (g && pos.x >= g.x && pos.x < g.x + g.width && pos.y >= g.y && pos.y < g.y + g.height) {
                return screens[i]
            }
        }
        return null
    }

    function desktopFor(screen) {
        try {
            if (screen && Workspace.currentDesktopForScreen) {
                var desktop = Workspace.currentDesktopForScreen(screen)
                if (desktop) return desktop
            }
        } catch (e) {
        }
        return Workspace.currentDesktop
    }

    function areaForScreen(screen) {
        if (!screen) {
            return plainRect(Workspace.clientArea(KWin.MaximizeArea, Workspace.screens[0], Workspace.currentDesktop))
        }
        return plainRect(Workspace.clientArea(KWin.MaximizeArea, screen, desktopFor(screen)))
    }

    function isOnDesktop(window, desktop) {
        if (!window || !desktop) return true
        if (window.onAllDesktops) return true
        var desktops = window.desktops
        for (var i = 0; desktops && i < desktops.length; i++) {
            if (desktops[i] === desktop || (desktops[i] && desktops[i].id === desktop.id)) {
                return true
            }
        }
        return false
    }

    function desktopIdForWindow(w) {
        try {
            if (w && w.desktops && w.desktops.length > 0 && w.desktops[0]) {
                return w.desktops[0].id
            }
        } catch (e) {
        }
        try {
            if (Workspace.currentDesktop) return Workspace.currentDesktop.id
        } catch (e) {
        }
        return null
    }

    // R1: a real user window we may snap.
    function isSnappable(window) {
        return !!window && !window.deleted && window.normalWindow
            && window.pid !== -1 && window.resizeable
            && !window.fullScreen && !window.minimized
    }

    function warnDefaultMinFrame(window) {
        var name = window && window.caption ? " para " + window.caption : ""
        warn("tamaño mínimo no disponible" + name + "; usando mínimo por defecto "
            + Logic.MIN_FRAME.width + "×" + Logic.MIN_FRAME.height)
    }

    function minFrameSize(window) {
        if (!window) {
            warnDefaultMinFrame(null)
            return Logic.normalizeMinFrame(null)
        }
        for (var i = 0; i < minFrameCache.length; i++) {
            if (minFrameCache[i].window === window) return minFrameCache[i].value
        }
        var raw = null
        try {
            var f = window.frameGeometry
            var c = window.clientGeometry
            var ms = window.minSize
            if (f && c && ms) {
                raw = {
                    width: Math.max(1, ms.width + Math.max(0, f.width - c.width)),
                    height: Math.max(1, ms.height + Math.max(0, f.height - c.height))
                }
            }
        } catch (e) {
            raw = null
        }
        var valid = !!raw && isFinite(raw.width) && isFinite(raw.height)
            && raw.width > 0 && raw.height > 0
        var value = Logic.normalizeMinFrame(raw)
        if (!valid) warnDefaultMinFrame(window)
        minFrameCache = minFrameCache.concat([{ window: window, value: value }])
        return value
    }

    function invalidateMinFrameCache(window) {
        if (!window) {
            minFrameCache = []
            return
        }
        var keep = []
        for (var i = 0; i < minFrameCache.length; i++) {
            if (minFrameCache[i].window !== window) keep.push(minFrameCache[i])
        }
        if (keep.length !== minFrameCache.length) minFrameCache = keep
    }

    function refreshDimZones(window) {
        var minFrame = minFrameSize(window)
        var out = []
        for (var i = 0; i < layouts.length; i++) {
            out.push(Logic.unfitZones(i, activeArea, snapGap, minFrame.width, minFrame.height))
        }
        dimZonesByLayout = out
    }

    function setSelection(layoutIndex, zoneId) {
        highlightedLayout = layoutIndex
        highlightedZone = zoneId
    }

    function clearSelection() {
        highlightedLayout = -1
        highlightedZone = ""
    }

    function firstValidZone(layoutIndex) {
        var zones = Logic.layoutAt(layoutIndex).zones
        var dim = dimZonesByLayout[layoutIndex] || []
        for (var i = 0; i < zones.length; i++) {
            if (dim.indexOf(zones[i].id) < 0) return zones[i]
        }
        return null
    }

    function selectFirstValid() {
        for (var li = 0; li < layouts.length; li++) {
            var z = firstValidZone(li)
            if (z) {
                setSelection(li, z.id)
                return
            }
        }
        clearSelection()
    }

    // ------------------------------------------------------------------
    // Window registry helpers
    // ------------------------------------------------------------------
    function hasPending(window) {
        for (var i = 0; i < pendingWrites.length; i++) {
            if (pendingWrites[i].window === window) return true
        }
        for (var j = 0; j < geometryAnimations.length; j++) {
            if (geometryAnimations[j].window === window) return true
        }
        return false
    }

    function hasPendingGeometry() {
        return pendingWrites.length > 0 || geometryAnimations.length > 0
    }

    function cancelPending(window) {
        var keep = []
        for (var i = 0; i < pendingWrites.length; i++) {
            if (pendingWrites[i].window !== window) keep.push(pendingWrites[i])
        }
        if (keep.length !== pendingWrites.length) pendingWrites = keep
        if (geometryAnimations.length > 0) {
            var keepAnim = geometryAnimations.filter(function (a) {
                return a.window !== window
            })
            if (keepAnim.length !== geometryAnimations.length) geometryAnimations = keepAnim
        }
    }

    function removeAssignment(window) {
        var a = Logic.assignmentOf(assignments, window)
        if (!a) return
        assignments = assignments.filter(function (x) { return x !== a })
    }

    function centeredRect(area, fraction) {
        var w = Math.max(1, Math.round(area.width * fraction))
        var h = Math.max(1, Math.round(area.height * fraction))
        return {
            x: Math.round(area.x + (area.width - w) / 2),
            y: Math.round(area.y + (area.height - h) / 2),
            width: w,
            height: h
        }
    }

    function clampRectToArea(rect, area, minFrame) {
        var mf = Logic.normalizeMinFrame(minFrame)
        var mw = mf.width
        var mh = mf.height
        var w = Math.min(area.width, Math.max(mw, rect ? rect.width : area.width))
        var h = Math.min(area.height, Math.max(mh, rect ? rect.height : area.height))
        var x = rect ? rect.x : area.x + (area.width - w) / 2
        var y = rect ? rect.y : area.y + (area.height - h) / 2
        x = Math.max(area.x, Math.min(x, area.x + area.width - w))
        y = Math.max(area.y, Math.min(y, area.y + area.height - h))
        return { x: x, y: y, width: w, height: h }
    }

    function captureRestoreRect(window, area) {
        try {
            if (!window.maximizeMode && !window.fullScreen && window.frameGeometry) {
                return plainRect(window.frameGeometry)
            }
        } catch (e) {
        }
        // Coming from MAXIMIZED/FULLSCREEN: the environment does not expose
        // the restored geometry reliably, so use a centred 70% rect (R5).
        return centeredRect(area, 0.7)
    }

    // Drop assignments whose window is gone, changed screen/desktop or was
    // moved externally (R9, R10, R11).
    function pruneAssignments() {
        var kept = []
        for (var i = 0; i < assignments.length; i++) {
            var a = assignments[i]
            var w = a.window
            if (!w || w.deleted || !w.normalWindow || w.pid === -1) continue
            var screen = w.output
            if (a.screenName && (!screen || screen.name !== a.screenName)) continue
            var wid = desktopIdForWindow(w)
            if (a.desktopId !== null && a.desktopId !== undefined && wid !== null && String(wid) !== String(a.desktopId)
                    && !w.onAllDesktops) {
                continue
            }
            if (!a.reservedMinimized && !a.suspended && !w.minimized && !w.fullScreen
                    && w.maximizeMode === 0 && a.rect && !hasPending(w)) {
                if (!Logic.rectsNearlyEqual(plainRect(w.frameGeometry), a.rect, 1)) continue
            }
            kept.push(a)
        }
        if (kept.length !== assignments.length) assignments = kept
    }

    // ------------------------------------------------------------------
    // Geometry writes (R13: up to 3 passes, ~100 ms; section 6.7: animated
    // non-interactive transitions of 150 ms with the exact target written at
    // the end, then the remaining R13 reassertion passes).
    // ------------------------------------------------------------------
    function clearNativeGeometryState(window) {
        try {
            if (window.tile !== null && window.tile !== undefined) window.tile = null
        } catch (e) {
        }
        try {
            if (window.maximizeMode) window.setMaximize(false, false)
        } catch (e) {
        }
    }

    function setFrameGeometry(window, rect) {
        try {
            window.frameGeometry = Qt.rect(rect.x, rect.y, rect.width, rect.height)
            return true
        } catch (e) {
            log("frameGeometry failed for " + window.caption + ": " + e)
            return false
        }
    }

    function queueReassert(window, target, total) {
        if (total > 1) {
            pendingWrites = pendingWrites.concat([{ window: window, rect: target, remaining: total - 1 }])
            if (!reassertTimer.running) reassertTimer.start()
        }
    }

    function writeSnapGeometry(window, rect, passes, animate) {
        if (!window || window.deleted) return false
        invalidateHoverPoll()
        var target = plainRect(rect)
        cancelPending(window)
        clearNativeGeometryState(window)
        var total = passes === undefined ? 3 : passes
        var shouldAnimate = animate !== false
            && geometryAnimationDuration > 0
            && total > 0
            && !window.minimized && !window.fullScreen
            && !resizeActive
        if (shouldAnimate) {
            var from = plainRect(window.frameGeometry)
            if (!Logic.rectsNearlyEqual(from, target, 0.5)) {
                // Write the start frame unchanged and let geometryAnimTimer
                // interpolate towards the exact target.
                geometryAnimations = geometryAnimations.concat([{
                    window: window,
                    from: from,
                    to: target,
                    start: Date.now(),
                    duration: geometryAnimationDuration,
                    passes: total
                }])
                return true
            }
        }
        if (!setFrameGeometry(window, target)) return false
        queueReassert(window, target, total)
        return true
    }

    function geometryAnimationTick() {
        if (geometryAnimations.length === 0) return
        var now = Date.now()
        var keep = []
        var completed = []
        for (var i = 0; i < geometryAnimations.length; i++) {
            var a = geometryAnimations[i]
            var w = a.window
            if (!w || w.deleted || w.minimized || w.fullScreen || w.maximizeMode) continue
            var t = a.duration > 0 ? (now - a.start) / a.duration : 1
            if (t >= 1) {
                clearNativeGeometryState(w)
                if (setFrameGeometry(w, a.to)) {
                    completed.push({ window: w, to: a.to, passes: a.passes })
                }
            } else {
                var r = Logic.animationRect(a.from, a.to, t)
                try {
                    w.frameGeometry = Qt.rect(r.x, r.y, r.width, r.height)
                } catch (e) {
                    log("animation frame failed for " + w.caption + ": " + e)
                }
                keep.push(a)
            }
        }
        geometryAnimations = keep
        for (var j = 0; j < completed.length; j++) {
            var c = completed[j]
            queueReassert(c.window, c.to, c.passes)
        }
        if (completed.length > 0) invalidateHoverPoll()
    }

    // Complete every in-flight animation immediately (screen/desktop change).
    function completeAllAnimations() {
        if (geometryAnimations.length === 0) return
        var list = geometryAnimations
        geometryAnimations = []
        invalidateHoverPoll()
        for (var i = 0; i < list.length; i++) {
            var a = list[i]
            var w = a.window
            if (!w || w.deleted) continue
            clearNativeGeometryState(w)
            if (setFrameGeometry(w, a.to)) {
                queueReassert(w, a.to, a.passes)
            }
        }
    }

    function reassertTick() {
        var keep = []
        for (var i = 0; i < pendingWrites.length; i++) {
            var p = pendingWrites[i]
            if (!p.window || p.window.deleted) continue
            clearNativeGeometryState(p.window)
            var current = null
            try {
                current = plainRect(p.window.frameGeometry)
            } catch (e) {
                current = null
            }
            if (!current || !Logic.rectsNearlyEqual(current, p.rect, 0.5)) {
                setFrameGeometry(p.window, p.rect)
            }
            p.remaining -= 1
            if (p.remaining > 0) keep.push(p)
        }
        pendingWrites = keep
        if (keep.length === 0) reassertTimer.stop()
    }

    // ------------------------------------------------------------------
    // Remembered floating size (R5/R6/R7, section 6.3)
    // ------------------------------------------------------------------
    function rememberedKeyFor(window) {
        if (!window) return ""
        try {
            return Logic.appIdentity({
                desktopFileName: window.desktopFileName,
                resourceClass: window.resourceClass,
                resourceName: window.resourceName
            })
        } catch (e) {
            return ""
        }
    }

    function windowGeometryState(window) {
        var a = Logic.assignmentOf(assignments, window)
        var tiled = false
        try {
            tiled = window.tile !== null && window.tile !== undefined
        } catch (e) {
            tiled = false
        }
        return {
            normalWindow: !!window.normalWindow,
            pid: window.pid,
            deleted: !!window.deleted,
            minimized: !!window.minimized,
            maximizeMode: Number(window.maximizeMode) || 0,
            fullScreen: !!window.fullScreen,
            tiled: tiled,
            zoned: !!a,
            suspended: !!(a && a.suspended),
            reservedMinimized: !!(a && a.reservedMinimized),
            busy: hasPending(window) || resizeActive
        }
    }

    function rememberFloatingSize(window, rect) {
        if (!window || window.deleted) return false
        var key = rememberedKeyFor(window)
        if (!key) return false
        var source = rect || window.frameGeometry
        var next = Logic.rememberWindowSize(rememberedSizes, key, plainRect(source),
            windowGeometryState(window))
        if (next === rememberedSizes) return false
        rememberedSizes = next
        rememberedState.setValue("sizes", Logic.serializeRememberedSizes(rememberedSizes))
        rememberedState.sync()
        var saved = Logic.rememberedSizeFor(rememberedSizes, key)
        if (saved) log("remembered floating size " + key + ": " + saved.width + "x" + saved.height)
        return true
    }

    function enqueueRememberedWindow(window) {
        if (!window || window.deleted || !window.normalWindow || window.pid === -1) return
        for (var i = 0; i < rememberedQueue.length; i++) {
            if (rememberedQueue[i].window === window) return
        }
        rememberedQueue = rememberedQueue.concat([{ window: window, ticks: 0 }])
    }

    function forgetQueuedWindow(window) {
        if (rememberedQueue.length === 0) return
        var keep = rememberedQueue.filter(function (item) { return item.window !== window })
        if (keep.length !== rememberedQueue.length) rememberedQueue = keep
    }

    function processRememberedQueue() {
        if (rememberedQueue.length === 0) return
        var keep = []
        for (var i = 0; i < rememberedQueue.length; i++) {
            var item = rememberedQueue[i]
            var w = item.window
            if (!w || w.deleted || !w.normalWindow || w.pid === -1) continue
            // Already snapped, suspended, maximized, fullscreen, native tiled
            // or minimized: never write or capture a remembered size here.
            if (Logic.assignmentOf(assignments, w) || w.minimized || w.maximizeMode
                    || w.fullScreen) continue
            var tiled = false
            try {
                tiled = w.tile !== null && w.tile !== undefined
            } catch (e) {
                tiled = false
            }
            if (tiled) continue
            item.ticks += 1
            if (item.ticks < rememberedApplyDelayTicks) {
                keep.push(item)
                continue
            }
            var key = rememberedKeyFor(w)
            if (!key) continue
            var screen = w.output || Workspace.screens[0]
            var area = areaForScreen(screen)
            if (!area || !w.resizeable) {
                if (item.ticks < rememberedApplyTimeoutTicks) keep.push(item)
                continue
            }
            var current = null
            try {
                current = plainRect(w.frameGeometry)
            } catch (e) {
                current = null
            }
            if (!current || current.width <= 0 || current.height <= 0) {
                if (item.ticks < rememberedApplyTimeoutTicks) keep.push(item)
                continue
            }
            var remembered = Logic.rememberedSizeFor(rememberedSizes, key)
            if (!remembered) {
                if (!rememberFloatingSize(w, current)
                        && item.ticks < rememberedApplyTimeoutTicks) {
                    keep.push(item)
                }
                continue
            }
            var target = Logic.rememberedWindowRect(current, remembered, area, minFrameSize(w))
            if (!target) continue
            var geometryChanged = !Logic.rectsNearlyEqual(current, target, 1)
            // Always run the R13 passes, even when the size already matches,
            // so a delayed restore by the application cannot win the race.
            writeSnapGeometry(w, target, 3, false)
            if (geometryChanged) {
                log("applied remembered floating size " + key + ": "
                    + target.width + "x" + target.height)
            }
        }
        rememberedQueue = keep
    }

    // ------------------------------------------------------------------
    // Window connections and lifecycle
    // ------------------------------------------------------------------
    function connectWindow(window) {
        invalidateHoverPoll()
        if (!window || window.pid === -1) return
        if (knownWindows.indexOf(window) >= 0) return
        knownWindows = knownWindows.concat([window])
        invalidateMinFrameCache(window)
        connectSignal(window, "minSizeChanged", function () {
            if (!root) return
            root.invalidateMinFrameCache(window)
        })
        connectSignal(window, "frameGeometryChanged", function () {
            if (!root) return
            // During an active tiling resize or our own pending writes the
            // geometry changes every frame; the session cache stays valid.
            if (root.resizeActive || root.hasPending(window)) return
            root.invalidateMinFrameCache(window)
        })
        connectSignal(window, "interactiveMoveResizeStarted", function () {
            if (!root) return
            if (window.move && window.resizeable) {
                root.dispatch("moveStarted", { window: window })
            } else if (!window.move) {
                root.dispatch("resizeStarted", { window: window })
            }
        })
        connectSignal(window, "interactiveMoveResizeStepped", function (geometry) {
            if (!root) return
            if (root.resizeSession && root.resizeSession.window === window) {
                root.dispatch("resizeTick", { window: window })
            }
        })
        connectSignal(window, "interactiveMoveResizeFinished", function () {
            if (!root) return
            root.dispatch("moveFinished", { window: window })
        })
        connectSignal(window, "minimizedChanged", function () {
            if (!root) return
            root.invalidateMinFrameCache(window)
            root.onWindowMinimizedChanged(window)
        })
        connectSignal(window, "maximizedAboutToChange", function (mode) {
            if (!root) return
            root.invalidateMinFrameCache(window)
            root.onWindowSuspendedChanged(window, mode !== 0 || window.fullScreen)
        })
        connectSignal(window, "fullScreenChanged", function () {
            if (!root) return
            root.invalidateMinFrameCache(window)
            root.onWindowSuspendedChanged(window, window.maximizeMode !== 0 || window.fullScreen)
        })
    }

    function onWindowMinimizedChanged(w) {
        invalidateHoverPoll()
        var a = Logic.assignmentOf(assignments, w)
        if (!a) {
            if (!w.minimized) enqueueRememberedWindow(w)
            return
        }
        if (w.minimized) {
            if (!a.reservedMinimized) {
                a.reservedMinimized = true
                cancelPending(w)
                log("minimized reservation: " + w.caption)
            }
        } else if (a.reservedMinimized) {
            a.reservedMinimized = false
            // A minimized maximized/fullscreen window comes back still
            // suspended; do not write slot geometry until it unsuspends.
            if (a.suspended || w.fullScreen || w.maximizeMode !== 0) {
                log("minimized reservation restored while suspended: " + w.caption)
                return
            }
            var area = areaForScreen(w.output || Workspace.screens[0])
            var r = a.resized && a.rect ? a.rect : Logic.slotRect(a.slot, area, snapGap)
            writeSnapGeometry(w, r)
        }
    }

    function onWindowSuspendedChanged(w, suspended) {
        invalidateHoverPoll()
        var a = Logic.assignmentOf(assignments, w)
        if (!a) {
            // Floating windows leaving MAXIMIZED/FULLSCREEN return to their
            // normal geometry: remember/capture it (never the suspended one).
            if (!suspended) enqueueRememberedWindow(w)
            return
        }
        if (suspended) {
            if (!a.suspended) {
                a.suspended = true
                a.lastSlot = a.slot
                cancelPending(w)
            }
        } else {
            Qt.callLater(function () { root.maybeRestoreSuspended(w) })
        }
    }

    function maybeRestoreSuspended(w) {
        if (!w || w.deleted) return
        var a = Logic.assignmentOf(assignments, w)
        if (!a || !a.suspended) return
        if (w.maximizeMode !== 0 || w.fullScreen || w.minimized) return
        var area = areaForScreen(w.output || Workspace.screens[0])
        var plan = Logic.planSuspendedRestore(assignments, w, area, snapGap)
        if (plan.type === "none") return
        a.suspended = false
        if (plan.type !== "reattach") {
            removeAssignment(w)
            return
        }
        for (var i = 0; i < plan.displacedReservations.length; i++) {
            removeAssignment(plan.displacedReservations[i].window)
        }
        a.slot = plan.slot
        a.lastSlot = null
        var r = a.resized && a.rect ? a.rect : Logic.slotRect(a.slot, area, snapGap)
        writeSnapGeometry(w, r)
    }

    // R6: unsnap restores the floating geometry.
    function unsnap(window) {
        var a = Logic.assignmentOf(assignments, window)
        if (!a) return
        removeAssignment(window)
        if (!window || window.deleted || window.minimized || window.fullScreen) return
        var area = areaForScreen(window.output || Workspace.screens[0])
        var mf = minFrameSize(window)
        var target = a.restoreRect
            ? clampRectToArea(a.restoreRect, area, mf)
            : clampRectToArea(centeredRect(area, 0.7), area, mf)
        writeSnapGeometry(window, target, 2)
    }

    // ------------------------------------------------------------------
    // Picker
    // ------------------------------------------------------------------
    function maximizeButtonRect(window) {
        try {
            var f = window.frameGeometry
            var c = window.clientGeometry
            if (!f || !c || !window.maximizable) return null
            var titleH = c.y - f.y
            if (titleH >= 10) {
                var scale = titleH / 28
                return {
                    x: f.x + f.width - 50 * scale + 1,
                    y: f.y,
                    width: Math.max(1, 24 * scale - 2),
                    height: titleH
                }
            }
            return {
                x: f.x + f.width - 50 + 1,
                y: f.y,
                width: 22,
                height: csdButtonH
            }
        } catch (e) {
            return null
        }
    }

    function enterPicker(window, origin) {
        if (!isSnappable(window)) return
        invalidateHoverPoll()
        if (assistOpen) closeAssist()
        clearSelection()
        pickerWindow = window
        var screen = window.output || screenAt(Workspace.cursorPos) || Workspace.screens[0]
        activeArea = areaForScreen(screen)
        refreshDimZones(window)
        var pg = pickerGrid
        var popupW = pg.cols * cardW + (pg.cols - 1) * cardGap + 2 * pad
        var popupH = pg.rows * cardH + (pg.rows - 1) * cardGap + 2 * pad
        var f = plainRect(window.frameGeometry)
        var c = plainRect(window.clientGeometry)
        var decorH = Math.max(0, c.y - f.y)
        if (decorH < 10) decorH = csdButtonH
        var below = f.y + decorH + 6
        var btn = maximizeButtonRect(window)
        var anchorX = btn ? btn.x + btn.width / 2 : f.x + f.width / 2
        pickerX = Math.max(activeArea.x, Math.min(anchorX - popupW / 2,
            activeArea.x + activeArea.width - popupW))
        pickerY = below + popupH <= activeArea.y + activeArea.height
            ? below
            : Math.max(activeArea.y, f.y - popupH - 6)
        uiState = origin === "hover" ? "PICKER_HOVER" : "PICKER_SHORTCUT"
        selectFirstValid()
        pickerLeaveTimer.stop()
        Qt.callLater(function () { root.syncDialogSize() })
        log("picker opened (" + origin + "): " + window.caption)
    }

    function closePicker() {
        if (!pickerVisible) return
        pickerLeaveTimer.stop()
        uiState = "IDLE"
        pickerWindow = null
        clearSelection()
        invalidateHoverPoll()
    }

    function onPickerKey(key) {
        if (!pickerVisible) return
        if (key === "Left" || key === "Right") {
            var n = layouts.length
            var cur = highlightedLayout >= 0 ? highlightedLayout : 0
            var next = key === "Left" ? (cur - 1 + n) % n : (cur + 1) % n
            var z = firstValidZone(next)
            setSelection(next, z ? z.id : "")
        } else if (key === "Up" || key === "Down" || key === "Tab") {
            if (highlightedLayout < 0) return
            var step = key === "Up" ? -1 : 1
            var dim = dimZonesByLayout[highlightedLayout] || []
            var zid = Logic.cycleZone(highlightedLayout, highlightedZone, step, dim)
            setSelection(highlightedLayout, zid)
        } else if (key === "Return" || key === "Space") {
            if (highlightedLayout < 0 || highlightedZone === "") return
            var win = pickerWindow
            var li = highlightedLayout
            var zi = highlightedZone
            closePicker()
            if (win) applySnap(win, li, zi, { activate: true })
        } else if (/^[1-7]$/.test(key)) {
            var idx = Number(key) - 1
            var z2 = firstValidZone(idx)
            setSelection(idx, z2 ? z2.id : "")
        }
    }

    function hitTestCards(pos) {
        var base = null
        try {
            base = selector.mapToGlobal(Qt.point(0, 0))
        } catch (e) {
            base = null
        }
        for (var pi = 0; pi < layouts.length; pi++) {
            var item = cardsRepeater.itemAt(pi)
            if (!item) continue
            var g = null
            if (base) {
                g = { x: base.x + item.x, y: base.y + item.y }
            } else {
                try {
                    g = item.mapToGlobal(Qt.point(0, 0))
                } catch (e) {
                    continue
                }
            }
            var zones = Logic.layoutAt(pi).zones
            var dim = dimZonesByLayout[pi] || []
            for (var zi = 0; zi < zones.length; zi++) {
                if (dim.indexOf(zones[zi].id) >= 0) continue
                var r = Logic.zoneRectIn(g.x, g.y, item.width, item.height, zones[zi])
                if (Logic.pointInRect(pos.x, pos.y, r, 0)) {
                    return { layout: pi, zone: zones[zi].id }
                }
            }
        }
        return null
    }

    function popupRect(margin) {
        var m = margin || 0
        return { x: x - m, y: y - m, width: width + 2 * m, height: height + 2 * m }
    }

    function updatePickerHover(pos) {
        if (!Logic.pointInRect(pos.x, pos.y, plainRect(Qt.rect(x, y, width, height)), 0)) return
        var hit = hitTestCards(pos)
        if (hit) setSelection(hit.layout, hit.zone)
    }

    function onHoverTick() {
        var pos = Workspace.cursorPos
        if (pickerVisible) {
            updatePickerHover(pos)
            if (uiState !== "PICKER_HOVER") return
            var inPopup = Logic.pointInRect(pos.x, pos.y, popupRect(8), 0)
            var btn = pickerWindow ? maximizeButtonRect(pickerWindow) : null
            var inBtn = btn && Logic.pointInRect(pos.x, pos.y, btn, 8)
            if (!inPopup && !inBtn) {
                if (!pickerLeaveTimer.running) pickerLeaveTimer.start()
            } else {
                pickerLeaveTimer.stop()
            }
            return
        }
        if (dragVisible || assistOpen || uiState === "POST_SNAP") return
        if (!hoverPollDirty
                && hoverPollX === pos.x && hoverPollY === pos.y
                && hoverPollState === uiState
                && hoverPollEnabled === hoverEnabled) {
            return
        }
        hoverPollDirty = false
        hoverPollX = pos.x
        hoverPollY = pos.y
        hoverPollState = uiState
        hoverPollEnabled = hoverEnabled
        if (!hoverEnabled) {
            if (uiState === "HOVER_PENDING") {
                hoverWindow = null
                hoverDwellTimer.stop()
                uiState = "IDLE"
            }
            return
        }
        var w = windowAt(pos)
        var btnRect = w ? maximizeButtonRect(w) : null
        var over = w && btnRect && Logic.pointInRect(pos.x, pos.y, btnRect, 2)
        if (over) {
            if (uiState === "HOVER_PENDING" && hoverWindow === w) return
            hoverWindow = w
            uiState = "HOVER_PENDING"
            hoverDwellTimer.restart()
            log("hover candidate: " + w.caption)
        } else if (uiState === "HOVER_PENDING") {
            hoverWindow = null
            hoverDwellTimer.stop()
            uiState = "IDLE"
        }
    }

    function onHoverDwell() {
        if (uiState !== "HOVER_PENDING") return
        var w = hoverWindow
        hoverWindow = null
        if (!w || w.deleted) {
            uiState = "IDLE"
            return
        }
        var btn = maximizeButtonRect(w)
        var pos = Workspace.cursorPos
        if (btn && Logic.pointInRect(pos.x, pos.y, btn, 4)) {
            enterPicker(w, "hover")
        } else {
            uiState = "IDLE"
        }
    }

    function windowAt(pos) {
        var order = Workspace.stackingOrder
        for (var i = order.length - 1; i >= 0; i--) {
            var w = order[i]
            if (!isSnappable(w)) continue
            var f = w.frameGeometry
            if (f && pos.x >= f.x && pos.x < f.x + f.width && pos.y >= f.y && pos.y < f.y + f.height) {
                return w
            }
        }
        return null
    }

    // ------------------------------------------------------------------
    // Drag to the top band
    // ------------------------------------------------------------------
    function retargetDrag() {
        var screen = screenAt(Workspace.cursorPos)
        if (!screen) return
        dragScreen = screen
        screenArea = areaForScreen(screen)
        screenGeometry = plainRect(screen.geometry)
        activeArea = screenArea
        refreshDimZones(dragWindow)
        placeInstantly = true
        syncDialogSize()
        Qt.callLater(function () { root.placeInstantly = false })
    }

    function onMoveStarted(window) {
        if (!window || window.deleted) return
        clearLimitHint()
        if (pickerVisible) closePicker()
        if (assistOpen) closeAssist()
        if (uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
        }
        hoverWindow = null
        hoverDwellTimer.stop()
        if (!dragTopEnabled) {
            uiState = "IDLE"
            return
        }
        cancelPending(window)
        dragWindow = window
        dragScreen = screenAt(Workspace.cursorPos) || window.output || Workspace.screens[0]
        if (!dragScreen) {
            dragWindow = null
            uiState = "IDLE"
            return
        }
        screenArea = areaForScreen(dragScreen)
        screenGeometry = plainRect(dragScreen.geometry)
        activeArea = screenArea
        refreshDimZones(window)
        clearSelection()
        uiState = "DRAG_RETRACTED"
        placeInstantly = true
        Qt.callLater(function () {
            root.placeInstantly = false
            root.syncDialogSize()
        })
        onDragTick()
    }

    function inPopup(pos, margin) {
        try {
            var g = selector.mapToGlobal(Qt.point(0, 0))
            return Logic.pointInRect(pos.x, pos.y,
                { x: g.x - margin, y: g.y - margin, width: selector.width + 2 * margin, height: selector.height + 2 * margin }, 0)
                && pos.y >= screenArea.y
        } catch (e) {
            return false
        }
    }

    function onDragTick() {
        if (!dragWindow || dragWindow.deleted || !dragWindow.move) {
            if (dragVisible) finishDrag()
            return
        }
        var pos = Workspace.cursorPos
        var screen = screenAt(pos)
        if (screen && screen !== dragScreen) retargetDrag()
        var band = Logic.bandSpan(screenArea.x, screenArea.width,
            Math.max(width, selectorW), 60)
        var inBand = pos.y >= screenArea.y && pos.y <= screenArea.y + activationDistance
            && pos.x >= band.left && pos.x <= band.right
        var hoveringPopup = uiState === "DRAG_FULL" && inPopup(pos, 6)
        if (!inBand && !hoveringPopup) {
            uiState = "DRAG_RETRACTED"
            clearSelection()
            return
        }
        var showDistance = topGap + selectorH
        var deep = hoveringPopup || (pos.y - screenArea.y) < showDistance
        if (deep) {
            uiState = "DRAG_FULL"
            var hit = hitTestCards(pos)
            if (hit) setSelection(hit.layout, hit.zone)
            else clearSelection()
        } else {
            uiState = "DRAG_PEEKING"
            clearSelection()
        }
    }

    function finishDrag() {
        invalidateHoverPoll()
        var win = dragWindow
        var layout = highlightedLayout
        var zone = highlightedZone
        dragWindow = null
        clearSelection()
        uiState = "IDLE"
        if (win && !win.deleted && layout >= 0 && zone !== "") {
            var res = applySnap(win, layout, zone, { activate: true })
            if (res === "ok" || res === "noop") return
        }
        if (win && !win.deleted && Logic.assignmentOf(assignments, win)) {
            unsnap(win)
        }
    }

    function onResizeStarted(window) {
        clearLimitHint()
        invalidateMinFrameCache()
        if (pickerVisible) closePicker()
        if (assistOpen) closeAssist()
        if (uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
        }
        hoverWindow = null
        hoverDwellTimer.stop()
        if (window) cancelPending(window)
        if (uiState !== "IDLE") uiState = "IDLE"
        startResizeSession(window)
    }

    // ------------------------------------------------------------------
    // Snap application (R4 / R13)
    // ------------------------------------------------------------------
    function applySnap(window, layoutIndex, zoneId, opts) {
        opts = opts || {}
        if (!isSnappable(window)) return "invalid"
        var slot = Logic.slotOf(layoutIndex, zoneId)
        if (!slot) return "invalid"
        pruneAssignments()
        var screen = window.output || Workspace.screens[0]
        var area = areaForScreen(screen)
        var mf = function (w, s) { return root.minFrameSize(w) }
        var scope = { screenName: screen ? screen.name : null, desktopId: desktopIdForWindow(window) }
        var plan = Logic.planSnap(assignments, window, slot, mf, area, snapGap, scope)
        if (plan.type === "reject") {
            log("snap rejected (" + plan.reason + ") for " + window.caption)
            return "reject"
        }
        if (plan.type === "noop") {
            log("snap noop (same slot) for " + window.caption)
            return "noop"
        }
        if (opts.activate) {
            try {
                if (Workspace.activeWindow !== window) Workspace.activeWindow = window
            } catch (e) {
            }
        }
        // A window coming from MAXIMIZED/FULLSCREEN still has its suspended
        // assignment in the registry; it is not ZONED yet, so this snap is a
        // first snap for the post-snap decision (5.5 / R18).
        var priorAssignment = Logic.assignmentOf(assignments, window)
        var hadAssignment = !!priorAssignment && !priorAssignment.suspended
        var i, m, w, ws, wa, targetRect, prev
        var displaced = plan.displacedReservations || []
        for (i = 0; i < displaced.length; i++) {
            removeAssignment(displaced[i].window)
        }
        var moves = plan.moves || []
        for (i = 0; i < moves.length; i++) {
            m = moves[i]
            w = m.window
            if (!w || w.deleted) continue
            ws = w.output || screen
            wa = areaForScreen(ws)
            targetRect = m.rect ? plainRect(m.rect) : Logic.slotRect(m.slot, wa, snapGap)
            prev = Logic.assignmentOf(assignments, w)
            if (prev) {
                prev.slot = m.slot
                prev.rect = targetRect
                prev.resized = !!m.rect
                prev.screenName = ws.name
                prev.desktopId = desktopIdForWindow(w)
                prev.area = wa
                prev.reservedMinimized = false
                prev.suspended = false
                assignments = assignments.slice()
            } else {
                var newRestoreRect = captureRestoreRect(w, wa)
                // Capture the floating size before the assignment/write makes
                // the window ZONED; MAXIMIZED/FULLSCREEN states are rejected
                // by Logic.isRememberableWindowState (they keep their previous
                // remembered size and never store the slot/restore fallback).
                rememberFloatingSize(w, newRestoreRect)
                assignments = assignments.concat([{
                    window: w, slot: m.slot, rect: targetRect, resized: !!m.rect,
                    screenName: ws.name, desktopId: desktopIdForWindow(w), area: wa,
                    restoreRect: newRestoreRect,
                    originLayout: layoutIndex, originZone: zoneId,
                    reservedMinimized: false, suspended: false, lastSlot: null
                }])
            }
            writeSnapGeometry(w, targetRect)
        }
        var evicted = plan.evicted || []
        for (i = 0; i < evicted.length; i++) {
            var e = evicted[i]
            removeAssignment(e.window)
            w = e.window
            if (!w || w.deleted || w.minimized) continue
            ws = w.output || screen
            wa = areaForScreen(ws)
            targetRect = clampRectToArea(e.restoreRect || centeredRect(wa, 0.7), wa, minFrameSize(w))
            writeSnapGeometry(w, targetRect, 2)
        }
        log("snap " + window.caption + " -> " + Logic.layoutAt(layoutIndex).id + "/" + zoneId
            + " (" + plan.type + ")")
        if (!opts.fromAssist) {
            var desktop = desktopFor(screen)
            lastSnap = {
                window: window, layout: layoutIndex, zone: zoneId, slot: slot,
                screen: screen, desktop: desktop,
                desktopId: desktop ? desktop.id : null,
                first: !hadAssignment
            }
            uiState = "POST_SNAP"
            settleRetryTimer.stop()
            settleTimer.restart()
        }
        return "ok"
    }

    // ------------------------------------------------------------------
    // Post-snap decision and Snap Assist / gaps menu (5.4, 5.5, R12, R18)
    // ------------------------------------------------------------------
    function userWindowsFor(screen, desktop) {
        var out = []
        var order = Workspace.stackingOrder
        for (var i = 0; i < order.length; i++) {
            var w = order[i]
            if (!w || w.deleted || !w.normalWindow || w.pid === -1) continue
            if (w.dock || w.desktopWindow || w.skipTaskbar) continue
            if (w.output !== screen) continue
            if (!isOnDesktop(w, desktop)) continue
            out.push({
                window: w, screenName: screen.name,
                desktopId: desktop ? desktop.id : null,
                onAllDesktops: !!w.onAllDesktops,
                minimized: !!w.minimized, isUserWindow: true
            })
        }
        return out
    }

    function nonMinimizedRects(screen, desktop) {
        var rects = []
        var list = userWindowsFor(screen, desktop)
        for (var i = 0; i < list.length; i++) {
            if (!list[i].minimized) rects.push(plainRect(list[i].window.frameGeometry))
        }
        return rects
    }

    function gatherAssistCandidates(ctx) {
        var out = []
        var order = Workspace.stackingOrder
        var area = areaForScreen(ctx.screen)
        for (var i = order.length - 1; i >= 0; i--) {
            var w = order[i]
            if (!isSnappable(w) || w.skipTaskbar) continue
            if (w === ctx.window) continue
            if (w.output !== ctx.screen) continue
            if (!isOnDesktop(w, ctx.desktop)) continue
            if (assistPlaced.indexOf(w) >= 0 || assistExcluded.indexOf(w) >= 0) continue
            if (Logic.occupiesAnyZone(ctx.layout, area, snapGap, plainRect(w.frameGeometry))) continue
            out.push(w)
            if (out.length >= 6) break
        }
        return out
    }

    function openFinder() {
        try {
            finderCall.call()
            log("opened KRunner")
        } catch (e) {
            log("KRunner call failed: " + e)
        }
    }

    function enterAssist(ctx, empty) {
        assistScreen = ctx.screen
        assistPlaced = []
        assistExcluded = []
        assistZones = empty || []
        assistWindows = gatherAssistCandidates(ctx)
        uiState = "ASSIST"
        log("assist open: " + assistZones.length + " empty zone(s), "
            + assistWindows.length + " candidate(s)")
    }

    function refreshAssist() {
        if (uiState !== "ASSIST") return
        if (!lastSnap || !lastSnap.window || lastSnap.window.deleted || !lastSnap.screen) {
            closeAssist()
            return
        }
        if (!snapAssist) {
            closeAssist()
            return
        }
        var ctx = lastSnap
        var area = areaForScreen(ctx.screen)
        var empty = Logic.emptyZones(ctx.layout, area, snapGap,
            nonMinimizedRects(ctx.screen, ctx.desktop))
        if (empty.length === 0) {
            closeAssist()
            return
        }
        assistZones = empty
        assistWindows = gatherAssistCandidates(ctx)
    }

    function closeAssist() {
        assistZones = []
        assistWindows = []
        assistPlaced = []
        assistExcluded = []
        assistScreen = null
        lastSnap = null
        if (uiState === "ASSIST") uiState = "IDLE"
    }

    function placeAssistWindow(window, zoneId) {
        if (uiState !== "ASSIST" || !lastSnap || !window || zoneId === "") return
        var ctx = lastSnap
        var res = applySnap(window, ctx.layout, zoneId, { activate: false, fromAssist: true })
        if (res === "ok" || res === "noop") {
            assistPlaced = assistPlaced.concat([window])
        } else {
            assistExcluded = assistExcluded.concat([window])
        }
        lastSnap = ctx
        uiState = "ASSIST"
        assistRefreshTimer.restart()
    }

    function onSettle() {
        if (uiState !== "POST_SNAP") return
        // Wait for geometry animations and R13 reassertion passes (section 6.7).
        if (hasPendingGeometry()) {
            settleRetryTimer.restart()
            return
        }
        var ctx = lastSnap
        lastSnap = null
        if (!ctx || !ctx.window || ctx.window.deleted || !ctx.screen) {
            uiState = "IDLE"
            return
        }
        if (!ctx.first) {
            uiState = "IDLE"
            return
        }
        var area = areaForScreen(ctx.screen)
        var empty = Logic.emptyZones(ctx.layout, area, snapGap,
            nonMinimizedRects(ctx.screen, ctx.desktop))
        var windows = userWindowsFor(ctx.screen, ctx.desktop)
        var settings = {
            snapAssist: snapAssist,
            finderOnAlone: finderOnAlone,
            screenName: ctx.screen.name,
            desktopId: ctx.desktop ? ctx.desktop.id : null
        }
        var decision = Logic.postSnapDecision(ctx.window, windows, empty, settings, ctx.first)
        log("post-snap decision: " + decision)
        if (decision === "finder") {
            uiState = "IDLE"
            openFinder()
        } else if (decision === "gaps") {
            lastSnap = ctx
            enterAssist(ctx, empty)
        } else {
            uiState = "IDLE"
        }
    }

    // ------------------------------------------------------------------
    // Environment changes
    // ------------------------------------------------------------------
    function onWindowRemoved(window) {
        invalidateHoverPoll()
        invalidateMinFrameCache(window)
        forgetQueuedWindow(window)
        if (resizeActive) cancelResizeSession(window)
        cancelPending(window)
        disconnectWindow(window)
        knownWindows = knownWindows.filter(function (w) { return w !== window })
        removeAssignment(window)
        if (dragWindow === window) {
            dragWindow = null
            clearSelection()
            if (dragVisible) uiState = "IDLE"
        }
        if (pickerWindow === window) closePicker()
        if (hoverWindow === window) {
            hoverWindow = null
            hoverDwellTimer.stop()
            if (uiState === "HOVER_PENDING") uiState = "IDLE"
        }
        if (assistOpen) {
            if (lastSnap && lastSnap.window === window) {
                closeAssist()
            } else if (assistWindows.indexOf(window) >= 0 || assistPlaced.indexOf(window) >= 0) {
                Qt.callLater(function () { root.refreshAssist() })
            }
        } else if (lastSnap && lastSnap.window === window) {
            if (uiState === "POST_SNAP") {
                settleTimer.stop()
                lastSnap = null
                uiState = "IDLE"
            }
        }
    }

    function onWindowActivated(window) {
        invalidateHoverPoll()
        clearLimitHint()
        if (assistOpen) {
            if (lastSnap && window === lastSnap.window) return
            if (assistPlaced.indexOf(window) >= 0) return
            closeAssist()
            return
        }
        if (pickerVisible && window && pickerWindow && window !== pickerWindow) {
            closePicker()
        }
    }

    function onEnvironmentChanged() {
        invalidateHoverPoll()
        invalidateMinFrameCache()
        clearLimitHint()
        completeAllAnimations()
        if (resizeActive) cancelResizeSession(null)
        if (dragVisible) {
            retargetDrag()
            uiState = "DRAG_RETRACTED"
            clearSelection()
            return
        }
        if (assistOpen) closeAssist()
        if (pickerVisible) closePicker()
        settleTimer.stop()
        lastSnap = null
        hoverWindow = null
        hoverDwellTimer.stop()
        if (uiState !== "IDLE") uiState = "IDLE"
    }

    function onConfigChanged() {
        invalidateHoverPoll()
        invalidateMinFrameCache()
        reloadKdeAnimationFactor()
        configRevision++
        if (!mouseResizeEnabled && resizeActive) cancelResizeSession(null)
        if (!snapAssist && assistOpen) closeAssist()
        if (!snapAssist && uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
            uiState = "IDLE"
        }
        if (!hoverEnabled && uiState === "HOVER_PENDING") {
            hoverWindow = null
            hoverDwellTimer.stop()
            uiState = "IDLE"
        }
        if (pickerVisible) Qt.callLater(function () { root.syncDialogSize() })
    }

    // ------------------------------------------------------------------
    // Limit hint (section 6.5 / R16 / R17)
    // ------------------------------------------------------------------
    function clearLimitHint() {
        if (limitHint !== null) limitHint = null
        limitHintTimer.stop()
    }

    function limitMessage(reason) {
        return reason === "screen" ? "Límite de pantalla"
            : reason === "gap" ? "Separación mínima"
            : "Tamaño mínimo"
    }

    function oppositeEdge(edge) {
        return edge === "left" ? "right" : edge === "right" ? "left"
            : edge === "up" ? "down" : "up"
    }

    function showLimitHint(plan, focusWindow, area) {
        if (!plan || !plan.limited || !plan.reasons || plan.reasons.length === 0
                || !plan.focusedRect || !area) {
            clearLimitHint()
            return
        }
        var rect = { x: plan.focusedRect.x, y: plan.focusedRect.y,
            width: plan.focusedRect.width, height: plan.focusedRect.height }
        var entries = []
        var message = ""
        for (var i = 0; i < plan.reasons.length; i++) {
            var r = plan.reasons[i]
            var neighbors = []
            var wins = r.windows || []
            for (var j = 0; j < wins.length; j++) {
                if (wins[j] === focusWindow) continue
                var na = Logic.assignmentOf(assignments, wins[j])
                if (!na) continue
                var nr = Logic.assignmentRect(na, area, snapGap)
                if (nr) neighbors.push({ rect: nr, edge: oppositeEdge(r.edge) })
            }
            entries.push({ edge: r.edge, rect: rect, neighbors: neighbors, reason: r.reason })
            if (message === "") message = limitMessage(r.reason)
        }
        var signature = JSON.stringify({ message: message, entries: entries })
        if (limitHint !== null && limitHint.signature === signature) {
            limitHintTimer.restart()
            return
        }
        limitHint = {
            area: { x: area.x, y: area.y, width: area.width, height: area.height },
            entries: entries,
            message: message,
            signature: signature
        }
        limitHintTimer.restart()
    }

    // ------------------------------------------------------------------
    // Window transitions: Super+arrow (sections 6.1 / 6.4, R15)
    // ------------------------------------------------------------------
    function onTransition(direction) {
        if (resizeActive) return
        var w = Workspace.activeWindow
        if (!w || w.deleted || !w.normalWindow || w.pid === -1 || !w.resizeable) return
        if (w.minimized || w.fullScreen) return
        if (dragVisible) return
        clearLimitHint()
        if (pickerVisible) closePicker()
        if (assistOpen) closeAssist()
        if (uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
            uiState = "IDLE"
        }
        if (uiState === "HOVER_PENDING") {
            hoverWindow = null
            hoverDwellTimer.stop()
            uiState = "IDLE"
        }
        pruneAssignments()
        var a = Logic.assignmentOf(assignments, w)
        var state = w.maximizeMode !== 0 ? "MAXIMIZED"
            : (a && !a.suspended && !a.reservedMinimized
                ? (Logic.slotState(a.slot) || "CUSTOM") : "FLOATING")
        var screen = w.output || Workspace.screens[0]
        var area = areaForScreen(screen)
        var mf = function (win, slot) { return root.minFrameSize(win) }
        var scope = { screenName: screen ? screen.name : null, desktopId: desktopIdForWindow(w) }
        var plan = Logic.planTransition(assignments, w, direction, state, mf, area, snapGap, scope)
        if (plan.type === "maximize") {
            log("transition " + state + " " + direction + " -> maximize")
            try { w.setMaximize(true, true) } catch (e) { log("maximize failed: " + e) }
            return
        }
        if (plan.type === "minimize") {
            log("transition " + state + " " + direction + " -> minimize")
            try { w.minimized = true } catch (e) { log("minimize failed: " + e) }
            return
        }
        if (plan.type === "unsnap") {
            if (w.maximizeMode !== 0) {
                var restore = a ? a.restoreRect : null
                if (a) removeAssignment(w)
                try { w.setMaximize(false, false) } catch (e) { log("restore failed: " + e) }
                if (restore) {
                    writeSnapGeometry(w, clampRectToArea(restore, area, minFrameSize(w)), 2)
                }
            } else if (a) {
                unsnap(w)
            }
            log("transition " + state + " " + direction + " -> floating")
            return
        }
        if (plan.type === "reject" || plan.type === "noop") {
            log("transition noop " + state + " " + direction + " (" + (plan.reason || plan.type) + ")")
            return
        }
        var lz = plan.targetSlot ? Logic.layoutZoneForSlot(plan.targetSlot) : null
        if (!lz) return
        var res = applySnap(w, lz.layout, lz.zone, { activate: true })
        log("transition " + state + " " + direction + " -> " + plan.type + " (" + res + ")")
    }

    // ------------------------------------------------------------------
    // Tiling resize: Super+Shift+arrow (section 6.5, R16)
    // ------------------------------------------------------------------
    function onResizeKey(direction) {
        if (resizeActive) return
        var w = Workspace.activeWindow
        if (!w || w.deleted || !w.normalWindow || w.pid === -1 || !w.resizeable) return
        if (w.minimized || w.fullScreen || w.maximizeMode !== 0) return
        if (dragVisible) return
        if (pickerVisible) closePicker()
        if (assistOpen) closeAssist()
        if (uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
            uiState = "IDLE"
        }
        if (uiState === "HOVER_PENDING") {
            hoverWindow = null
            hoverDwellTimer.stop()
            uiState = "IDLE"
        }
        pruneAssignments()
        var a = Logic.assignmentOf(assignments, w)
        if (!a || a.suspended || a.reservedMinimized) return
        clearLimitHint()
        var screen = w.output || Workspace.screens[0]
        var area = areaForScreen(screen)
        var step = (direction === "left" || direction === "right")
            ? Math.max(1, Math.round(area.width * resizeStep / 100))
            : Math.max(1, Math.round(area.height * resizeStep / 100))
        var deltas = { left: 0, right: 0, up: 0, down: 0 }
        deltas[direction] = step
        var mf = function (win, slot) { return root.minFrameSize(win) }
        var plan = Logic.planResize(assignments, w, deltas, mf, area, snapGap)
        if (plan.type === "resize") {
            for (var i = 0; i < plan.rects.length; i++) {
                var item = plan.rects[i]
                var ta = Logic.assignmentOf(assignments, item.window)
                if (!ta) continue
                ta.rect = { x: item.rect.x, y: item.rect.y,
                    width: item.rect.width, height: item.rect.height }
                ta.resized = true
                writeSnapGeometry(item.window, item.rect)
            }
            assignments = assignments.slice()
        }
        if (plan.limited) {
            showLimitHint(plan, w, area)
        } else {
            clearLimitHint()
        }
        log("resize key " + direction + " " + step + "px: " + plan.type
            + (plan.limited ? " (limited)" : "") + " " + w.caption)
    }

    // ------------------------------------------------------------------
    // Mouse tiling resize session (section 6.6, R17)
    // ------------------------------------------------------------------
    function writeResizeGeometry(window, rect) {
        if (!window || window.deleted || !rect) return
        try {
            if (window.tile !== null && window.tile !== undefined) window.tile = null
        } catch (e) {
        }
        try {
            window.frameGeometry = Qt.rect(rect.x, rect.y, rect.width, rect.height)
        } catch (e) {
            log("resize geometry failed: " + e)
        }
    }

    function restoreResizeLiveAssignments(session, skipWindow) {
        for (var i = 0; i < session.live.length; i++) {
            var lv = session.live[i]
            if (!lv || lv.window === skipWindow) continue
            var cur = Logic.assignmentOf(assignments, lv.window)
            if (!cur) continue
            cur.rect = lv.originalRect ? plainRect(lv.originalRect) : null
            cur.resized = lv.originalResized
        }
    }

    function startResizeSession(window) {
        if (resizeSession) return
        if (!mouseResizeEnabled) return
        if (!window || window.deleted || !window.normalWindow || window.pid === -1
                || !window.resizeable) return
        if (window.minimized || window.fullScreen || window.maximizeMode !== 0) return
        var focusAssignment = Logic.assignmentOf(assignments, window)
        if (!focusAssignment || focusAssignment.suspended
                || focusAssignment.reservedMinimized) return
        var screen = window.output || screenAt(Workspace.cursorPos) || Workspace.screens[0]
        if (!screen) return
        var area = areaForScreen(screen)
        var focusRect = Logic.assignmentRect(focusAssignment, area, snapGap)
        if (!focusRect) return
        var actualFocus = plainRect(window.frameGeometry)
        var origin = Workspace.cursorPos
        var edges = Logic.mouseResizeEdges(actualFocus, origin)
        if (edges.length === 0) return

        var snapshot = []
        var live = []
        var targets = []
        for (var i = 0; i < assignments.length; i++) {
            var item = assignments[i]
            if (!item || !item.window || item.window.deleted) continue
            if (item.screenName && focusAssignment.screenName
                    && item.screenName !== focusAssignment.screenName) continue
            if (item.desktopId !== null && item.desktopId !== undefined
                    && focusAssignment.desktopId !== null && focusAssignment.desktopId !== undefined
                    && String(item.desktopId) !== String(focusAssignment.desktopId)) continue
            if (item.suspended || item.reservedMinimized || !item.slot) continue
            var eff = Logic.assignmentRect(item, area, snapGap)
            if (!eff) continue
            snapshot.push({
                window: item.window, slot: item.slot, rect: plainRect(eff), resized: true,
                screenName: item.screenName, desktopId: item.desktopId,
                suspended: false, reservedMinimized: false
            })
            live.push({
                window: item.window,
                originalRect: item.rect ? plainRect(item.rect) : null,
                originalResized: !!item.resized,
                effective: plainRect(eff)
            })
            targets.push(plainRect(eff))
            cancelPending(item.window)
        }
        if (snapshot.length === 0) return
        resizeSession = {
            window: window,
            screen: screen,
            area: { x: area.x, y: area.y, width: area.width, height: area.height },
            snapshot: snapshot,
            live: live,
            targets: targets,
            origin: { x: origin.x, y: origin.y },
            edges: edges,
            initialFocusActual: actualFocus,
            initialFocusEffective: plainRect(focusRect),
            lastPlan: null,
            lastFocusRect: plainRect(focusRect),
            updating: false,
            lastCursor: null
        }
        invalidateHoverPoll()
        log("resize session start " + window.caption + " edges=" + edges.join(","))
    }

    function onResizeTick(window) {
        var s = resizeSession
        if (!s) return
        if (window && window !== s.window) return
        if (s.updating) return
        if (!s.window || s.window.deleted || !s.window.normalWindow
                || s.window.minimized || s.window.fullScreen
                || s.window.maximizeMode !== 0) {
            cancelResizeSession(null)
            return
        }
        var cursor = Workspace.cursorPos
        if (s.lastCursor && s.lastCursor.x === cursor.x && s.lastCursor.y === cursor.y) return
        s.lastCursor = { x: cursor.x, y: cursor.y }
        var dx = cursor.x - s.origin.x
        var dy = cursor.y - s.origin.y
        var deltas = Logic.mouseResizeDeltas(s.edges, dx, dy)
        var mf = function (win, slot) { return root.minFrameSize(win) }
        var plan = Logic.planResize(s.snapshot, s.window, deltas, mf, s.area, snapGap)
        if (plan.type === "noop" && plan.reason === "floating") {
            cancelResizeSession(null)
            return
        }
        var targets = []
        var i
        var j
        for (i = 0; i < s.snapshot.length; i++) {
            targets.push(plainRect(s.snapshot[i].rect))
        }
        for (i = 0; i < plan.rects.length; i++) {
            var move = plan.rects[i]
            for (j = 0; j < s.snapshot.length; j++) {
                if (s.snapshot[j].window === move.window) {
                    targets[j] = plainRect(move.rect)
                    break
                }
            }
        }
        s.updating = true
        var changed = false
        var focusTarget = s.lastFocusRect
        for (i = 0; i < s.snapshot.length; i++) {
            var target = targets[i]
            var prev = s.targets[i]
            if (!prev || !Logic.rectsNearlyEqual(prev, target, 0.01)) {
                writeResizeGeometry(s.snapshot[i].window, target)
                s.targets[i] = plainRect(target)
                changed = true
                var lv = s.live[i]
                var cur = Logic.assignmentOf(assignments, lv.window)
                if (cur) {
                    if (Logic.rectsNearlyEqual(target, lv.effective, 0.01)) {
                        cur.rect = lv.originalRect ? plainRect(lv.originalRect) : null
                        cur.resized = lv.originalResized
                    } else {
                        cur.rect = plainRect(target)
                        cur.resized = true
                    }
                }
            }
            if (s.snapshot[i].window === s.window) {
                focusTarget = target
            }
        }
        if (changed) {
            assignments = assignments.slice()
        }
        s.updating = false
        s.lastPlan = plan
        s.lastFocusRect = plainRect(focusTarget)
        if (plan.limited) {
            showLimitHint(plan, s.window, s.area)
        } else {
            clearLimitHint()
        }
    }

    function cancelResizeSession(removedWindow) {
        var s = resizeSession
        if (!s) return
        resizeSession = null
        invalidateMinFrameCache()
        invalidateHoverPoll()
        clearLimitHint()
        for (var i = 0; i < s.snapshot.length; i++) {
            var w = s.snapshot[i].window
            if (!w || w === removedWindow || w.deleted) continue
            var restore = s.snapshot[i].rect
            if (w === s.window
                    || !Logic.rectsNearlyEqual(s.targets[i], restore, 0.01)) {
                writeResizeGeometry(w, restore)
            }
        }
        restoreResizeLiveAssignments(s, removedWindow)
        assignments = assignments.slice()
        log("resize session cancelled")
    }

    function finishResizeSession() {
        var s = resizeSession
        if (!s) return
        var w = s.window
        var actual = (w && !w.deleted) ? plainRect(w.frameGeometry) : null
        var cancelled = !w || w.deleted
        if (!cancelled && actual && s.lastPlan && s.lastPlan.type === "resize"
                && !Logic.rectsNearlyEqual(s.lastFocusRect, s.initialFocusActual, 2)
                && Logic.rectsNearlyEqual(actual, s.initialFocusActual, 2)) {
            cancelled = true
        }
        resizeSession = null
        invalidateMinFrameCache()
        invalidateHoverPoll()
        clearLimitHint()
        var i
        if (cancelled) {
            for (i = 0; i < s.snapshot.length; i++) {
                var cw = s.snapshot[i].window
                if (!cw || cw.deleted) continue
                if (cw === w
                        || !Logic.rectsNearlyEqual(s.targets[i], s.snapshot[i].rect, 0.01)) {
                    writeResizeGeometry(cw, s.snapshot[i].rect)
                }
            }
            restoreResizeLiveAssignments(s, w && w.deleted ? w : null)
            assignments = assignments.slice()
            log("resize session cancelled (restored snapshot)")
            return
        }
        var changed = false
        for (i = 0; i < s.snapshot.length; i++) {
            var target = s.targets[i]
            var same = Logic.rectsNearlyEqual(target, s.snapshot[i].rect, 0.01)
            var lv = s.live[i]
            var win = s.snapshot[i].window
            var cur = (lv && win && !win.deleted)
                ? Logic.assignmentOf(assignments, win) : null
            if (!same) {
                if (win && !win.deleted) {
                    // Already at the dragged geometry: commit immediately, no
                    // re-animation (section 6.7).
                    writeSnapGeometry(win, target, 2, false)
                }
                if (cur) {
                    cur.rect = plainRect(target)
                    cur.resized = true
                }
                changed = true
            } else if (cur) {
                cur.rect = lv.originalRect ? plainRect(lv.originalRect) : null
                cur.resized = lv.originalResized
            }
        }
        if (changed) {
            assignments = assignments.slice()
            log("resize session committed " + w.caption)
        } else {
            log("resize session finished without changes")
        }
    }

    // ------------------------------------------------------------------
    // UI FSM entry point
    // ------------------------------------------------------------------
    function handleShortcut() {
        if (pickerVisible) {
            closePicker()
            return
        }
        if (dragVisible) return
        if (assistOpen) closeAssist()
        if (uiState === "POST_SNAP") {
            settleTimer.stop()
            lastSnap = null
            uiState = "IDLE"
        }
        if (uiState === "HOVER_PENDING") {
            hoverWindow = null
            hoverDwellTimer.stop()
            uiState = "IDLE"
        }
        var w = Workspace.activeWindow
        if (isSnappable(w)) {
            enterPicker(w, "shortcut")
        }
    }

    function dispatch(event, payload) {
        payload = payload || {}
        switch (event) {
        case "shortcut":
            handleShortcut()
            break
        case "transition":
            onTransition(payload.direction)
            break
        case "resizeKey":
            onResizeKey(payload.direction)
            break
        case "resizeTick":
            onResizeTick(payload.window)
            break
        case "hoverTick":
            onHoverTick()
            break
        case "dwell":
            onHoverDwell()
            break
        case "leaveElapsed":
            if (uiState === "PICKER_HOVER") closePicker()
            break
        case "moveStarted":
            onMoveStarted(payload.window)
            break
        case "resizeStarted":
            onResizeStarted(payload.window)
            break
        case "dragTick":
            onDragTick()
            break
        case "moveFinished":
            if (dragWindow === payload.window) {
                finishDrag()
            } else if (resizeSession && resizeSession.window === payload.window) {
                finishResizeSession()
            }
            // A user move/resize that left the window floating updates its
            // remembered size; zoned/suspended states are ignored by Logic.
            rememberFloatingSize(payload.window)
            break
        case "settleElapsed":
            onSettle()
            break
        case "pickerKey":
            onPickerKey(payload.key)
            break
        case "cardHover":
            if (pickerVisible && payload.layout >= 0 && payload.zone
                    && (dimZonesByLayout[payload.layout] || []).indexOf(payload.zone) < 0) {
                setSelection(payload.layout, payload.zone)
            }
            break
        case "zonePicked":
            if (!pickerVisible) break
            var win = pickerWindow
            var li = payload.layout
            var zi = payload.zone
            if (win && (dimZonesByLayout[li] || []).indexOf(zi) >= 0) break
            closePicker()
            if (win) applySnap(win, li, zi, { activate: true })
            break
        case "assistPlace":
            placeAssistWindow(payload.window, payload.zoneId)
            break
        case "assistDigit":
            if (assistOpen && payload.index >= 0 && payload.index < assistWindows.length
                    && assistZones.length > 0) {
                placeAssistWindow(assistWindows[payload.index], assistZones[0].id)
            }
            break
        case "dismiss":
            if (assistOpen) closeAssist()
            else if (pickerVisible) closePicker()
            break
        case "windowAdded":
            connectWindow(payload.window)
            enqueueRememberedWindow(payload.window)
            break
        case "windowRemoved":
            onWindowRemoved(payload.window)
            break
        case "windowActivated":
            onWindowActivated(payload.window)
            break
        case "screensChanged":
        case "currentDesktopChanged":
            onEnvironmentChanged()
            break
        case "configChanged":
            onConfigChanged()
            break
        default:
            log("unknown event: " + event)
            break
        }
    }

    // ------------------------------------------------------------------
    // Startup
    // ------------------------------------------------------------------
    Component.onCompleted: {
        rememberedState.sync()
        rememberedSizes = Logic.parseRememberedSizes(rememberedState.value("sizes", "{}"))
        var order = Workspace.stackingOrder
        for (var i = 0; i < order.length; i++) {
            connectWindow(order[i])
        }
        try {
            var screen = screenAt(Workspace.cursorPos) || Workspace.screens[0]
            if (screen) {
                screenArea = areaForScreen(screen)
                screenGeometry = plainRect(screen.geometry)
                activeArea = screenArea
            }
        } catch (e) {
        }
        console.info("[dinamic-win11-tiling] loaded, screens=" + Workspace.screens.length)
        reloadKdeAnimationFactor()
        startBootstrap()
    }

    Component.onDestruction: {
        for (var i = 0; i < signalBindings.length; i++) {
            disconnectSignal(signalBindings[i])
        }
        signalBindings = []
        knownWindows = []
        pendingWrites = []
        geometryAnimations = []
        minFrameCache = []
        rememberedQueue = []
    }

    // ------------------------------------------------------------------
    // UI
    // ------------------------------------------------------------------
    Item {
        id: content
        implicitWidth: root.selectorW
        implicitHeight: root.selectorH

        Connections {
            target: Options
            function onConfigChanged() { root.dispatch("configChanged") }
        }

        Connections {
            target: Workspace
            function onWindowAdded(window) { root.dispatch("windowAdded", { window: window }) }
            function onWindowRemoved(window) { root.dispatch("windowRemoved", { window: window }) }
            function onWindowActivated(window) { root.dispatch("windowActivated", { window: window }) }
            function onCurrentDesktopChanged() { root.dispatch("currentDesktopChanged") }
            function onScreensChanged() { root.dispatch("screensChanged") }
        }

        // Layout cards grid. Positions come from Logic.cardOrigin — the
        // same source the hit-tests use via mapToGlobal.
        Item {
            id: selector
            implicitWidth: root.selectorW
            implicitHeight: root.selectorH
            width: root.selectorW
            height: root.selectorH

            Repeater {
                id: cardsRepeater
                model: root.layouts

                LayoutCard {
                    required property var modelData
                    required property int index

                    readonly property int globalIndex: index
                    readonly property var origin: Logic.cardOrigin(index, root.layouts.length,
                        root.grid.cols, root.cardW, root.cardH, root.cardGap)

                    x: root.pad + origin.x
                    y: root.pad + origin.y
                    width: root.cardW
                    height: root.cardH
                    layout: modelData
                    highlightedZone: root.highlightedLayout === globalIndex ? root.highlightedZone : ""
                    dimZones: root.dimZonesByLayout[globalIndex] || []
                    interactive: root.pickerVisible

                    onZoneHovered: function (zoneId) {
                        root.dispatch("cardHover", { layout: globalIndex, zone: zoneId })
                    }
                    onZonePicked: function (zoneId) {
                        root.dispatch("zonePicked", { layout: globalIndex, zone: zoneId })
                    }
                }
            }
        }

        // Full-screen zone preview (input-transparent). Must be a
        // PlasmaCore.Dialog with outputOnly: true: KWin only skips internal
        // windows in its pointer hit-test when the QWindow carries this
        // property; a plain QuickWindow with WindowTransparentForInput still
        // intercepts clicks and hover.
        PlasmaCore.Dialog {
            id: previewOverlay
            title: "[dinamic-win11-tiling] preview"
            type: PlasmaCore.Dialog.OnScreenDisplay
            location: PlasmaCore.Types.Desktop
            outputOnly: true
            backgroundHints: PlasmaCore.Dialog.NoBackground
            flags: Qt.BypassWindowManagerHint | Qt.FramelessWindowHint
            x: root.previewRect.x
            y: root.previewRect.y
            visible: root.previewRect.width > 0

            Rectangle {
                width: Math.max(1, root.previewRect.width)
                height: Math.max(1, root.previewRect.height)
                radius: 10
                color: root.dragPreviewFill
                border.color: root.plasmaOverlayBorder
                border.width: 2
            }
        }

        // Limit hint (section 6.5): input-transparent overlay with a red edge
        // over the clipping border (and the limiting neighbour when its
        // minFrame caps the step) plus a short message. Independent from the
        // UI FSM; auto-hides after ~600 ms.
        // Reuse an identical hint to avoid rebuilding the overlay every drag
        // tick while restarting the auto-hide timer.
        PlasmaCore.Dialog {
            id: limitHintOverlay
            title: "[dinamic-win11-tiling] limit-hint"
            type: PlasmaCore.Dialog.OnScreenDisplay
            location: PlasmaCore.Types.Desktop
            outputOnly: true
            backgroundHints: PlasmaCore.Dialog.NoBackground
            flags: Qt.BypassWindowManagerHint | Qt.FramelessWindowHint
            visible: root.limitHintVisible
            readonly property var hint: root.limitHint
            readonly property var hintArea: hint ? hint.area : { x: 0, y: 0, width: 1, height: 1 }
            readonly property int margin: 4
            readonly property int ox: hintArea.x - margin
            readonly property int oy: hintArea.y - margin
            x: ox
            y: oy
            width: Math.max(1, hintArea.width + 2 * margin)
            height: Math.max(1, hintArea.height + 2 * margin)

            Item {
                width: Math.max(1, limitHintOverlay.hintArea.width + 2 * limitHintOverlay.margin)
                height: Math.max(1, limitHintOverlay.hintArea.height + 2 * limitHintOverlay.margin)

                Repeater {
                    model: limitHintOverlay.hint ? limitHintOverlay.hint.entries : []

                    Item {
                        id: hintEntry
                        required property var modelData
                        readonly property var focusRect: modelData.rect
                        readonly property string edge: modelData.edge

                        Rectangle {
                            color: "#e53935"
                            radius: 1
                            x: hintEntry.edge === "left" ? hintEntry.focusRect.x - limitHintOverlay.ox - 1.5
                                : hintEntry.edge === "right" ? hintEntry.focusRect.x + hintEntry.focusRect.width - limitHintOverlay.ox - 1.5
                                : hintEntry.focusRect.x - limitHintOverlay.ox
                            y: hintEntry.edge === "up" ? hintEntry.focusRect.y - limitHintOverlay.oy - 1.5
                                : hintEntry.edge === "down" ? hintEntry.focusRect.y + hintEntry.focusRect.height - limitHintOverlay.oy - 1.5
                                : hintEntry.focusRect.y - limitHintOverlay.oy
                            width: (hintEntry.edge === "left" || hintEntry.edge === "right") ? 3 : hintEntry.focusRect.width
                            height: (hintEntry.edge === "up" || hintEntry.edge === "down") ? 3 : hintEntry.focusRect.height
                        }

                        Repeater {
                            model: hintEntry.modelData.neighbors || []

                            Rectangle {
                                id: neighborMark
                                required property var modelData
                                readonly property var nr: modelData.rect
                                readonly property string ne: modelData.edge
                                color: "#e53935"
                                radius: 1
                                x: neighborMark.ne === "left" ? neighborMark.nr.x - limitHintOverlay.ox - 1.5
                                    : neighborMark.ne === "right" ? neighborMark.nr.x + neighborMark.nr.width - limitHintOverlay.ox - 1.5
                                    : neighborMark.nr.x - limitHintOverlay.ox
                                y: neighborMark.ne === "up" ? neighborMark.nr.y - limitHintOverlay.oy - 1.5
                                    : neighborMark.ne === "down" ? neighborMark.nr.y + neighborMark.nr.height - limitHintOverlay.oy - 1.5
                                    : neighborMark.nr.y - limitHintOverlay.oy
                                width: (neighborMark.ne === "left" || neighborMark.ne === "right") ? 3 : neighborMark.nr.width
                                height: (neighborMark.ne === "up" || neighborMark.ne === "down") ? 3 : neighborMark.nr.height
                            }
                        }
                    }
                }

                Rectangle {
                    id: limitLabel
                    readonly property var entry: limitHintOverlay.hint && limitHintOverlay.hint.entries.length > 0
                        ? limitHintOverlay.hint.entries[0] : null
                    readonly property var fr: entry ? entry.rect : ({ x: 0, y: 0, width: 0, height: 0 })
                    readonly property string edge: entry ? entry.edge : ""
                    readonly property real rawX: edge === "right"
                        ? fr.x + fr.width - limitHintOverlay.ox - width - 8
                        : fr.x - limitHintOverlay.ox + 8
                    readonly property real rawY: edge === "down"
                        ? fr.y + fr.height - limitHintOverlay.oy - height - 8
                        : fr.y - limitHintOverlay.oy + 8
                    x: Math.max(4, Math.min(rawX, limitHintOverlay.width - width - 4))
                    y: Math.max(4, Math.min(rawY, limitHintOverlay.height - height - 4))
                    width: limitLabelText.implicitWidth + 16
                    height: limitLabelText.implicitHeight + 8
                    radius: 4
                    color: Qt.rgba(0.9, 0.22, 0.21, 0.94)

                    Text {
                        id: limitLabelText
                        anchors.centerIn: parent
                        text: limitHintOverlay.hint ? limitHintOverlay.hint.message : ""
                        color: "white"
                        font.pixelSize: 12
                        font.bold: true
                    }
                }
            }
        }

        // Snap Assist / gaps menu: one lit zone per empty zone; a click on
        // a zone (outside the cards) dismisses the assist.
        Instantiator {
            active: root.assistOpen
            model: root.assistZones

            delegate: QuickWindow.Window {
                required property var modelData
                // Visual inset only: emptyZones/zoneRect/planSnap keep the
                // exact slot rect and the cards stay anchored to it.
                readonly property var shapeRect: Logic.insetRect(modelData.rect,
                    root.assistZonePadding)

                title: "[dinamic-win11-tiling] assist-" + modelData.id
                flags: Qt.BypassWindowManagerHint | Qt.FramelessWindowHint | Qt.ToolTip
                color: "transparent"
                transientParent: null
                x: shapeRect.x
                y: shapeRect.y
                width: Math.max(1, shapeRect.width)
                height: Math.max(1, shapeRect.height)
                visible: true

                Rectangle {
                    anchors.fill: parent
                    radius: 10
                    color: root.assistZoneFill
                    border.color: root.plasmaOverlayBorder
                    border.width: 2
                }

                MouseArea {
                    anchors.fill: parent
                    onClicked: root.dispatch("dismiss")
                }
            }
        }

        // Snap Assist cards, shown in the first empty zone (expanded to
        // fit the grid, clamped inside the work area).
        QuickWindow.Window {
            id: assistCardsWindow
            title: "[dinamic-win11-tiling] assist-cards"
            flags: Qt.BypassWindowManagerHint | Qt.FramelessWindowHint | Qt.ToolTip
            color: "transparent"
            transientParent: null
            readonly property var firstZone: root.assistZones.length > 0 ? root.assistZones[0].rect : null
            readonly property int gridW: root.assistCols * root.assistCardW
                + Math.max(0, root.assistCols - 1) * root.assistCardGap + 2 * root.pad
            readonly property int gridH: root.assistRows * root.assistCardH
                + Math.max(0, root.assistRows - 1) * root.assistCardGap + 2 * root.pad
            x: firstZone ? Math.max(root.activeArea.x, Math.min(firstZone.x,
                root.activeArea.x + root.activeArea.width - gridW)) : 0
            y: firstZone ? Math.max(root.activeArea.y, Math.min(firstZone.y,
                root.activeArea.y + root.activeArea.height - gridH)) : 0
            width: Math.max(1, gridW)
            height: Math.max(1, gridH)
            visible: root.assistOpen && root.assistWindows.length > 0

            Rectangle {
                anchors.fill: parent
                radius: 10
                color: Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor,
                    Kirigami.Theme.textColor, 0.08)
                border.width: 1
                border.color: Kirigami.ColorUtils.tintWithAlpha(Kirigami.Theme.backgroundColor,
                    Kirigami.Theme.textColor, 0.3)
            }

            Repeater {
                model: root.assistWindows

                AssistCard {
                    required property var modelData
                    required property int index

                    x: root.pad + (index % root.assistCols) * (root.assistCardW + root.assistCardGap)
                    y: root.pad + Math.floor(index / root.assistCols) * (root.assistCardH + root.assistCardGap)
                    width: root.assistCardW
                    height: root.assistCardH
                    window: modelData
                    digit: index + 1

                    onChosen: {
                        root.dispatch("assistPlace", {
                            window: modelData,
                            zoneId: root.assistZones.length > 0 ? root.assistZones[0].id : ""
                        })
                    }
                }
            }
        }

        // KRunner: launched after the first snap when it is the only window
        // (section 5.5 / R18). Declarative KWin scripts do not get the legacy
        // JavaScript global callDBus(); DBusCall is the org.kde.kwin type for
        // asynchronous session bus calls.
        DBusCall {
            id: finderCall
            service: "org.kde.krunner"
            path: "/App"
            dbusInterface: "org.kde.krunner.App"
            method: "display"
            onFinished: root.log("KRunner displayed")
            onFailed: root.log("KRunner call failed")
        }

        // Packaged bootstrap state files and D-Bus calls (section 9.3).
        Settings {
            id: bootstrapState
            location: root.bootstrapIniUrl
            category: "bootstrap"
        }
        Settings {
            id: backupState
            location: root.backupIniUrl
            category: "native-shortcuts"
        }
        Settings {
            id: watcherState
            location: root.watcherIniUrl
            category: "watcher"
        }
        Settings {
            id: rememberedState
            location: root.rememberedIniUrl
            category: "remembered-size"
        }
        Settings {
            id: kdeAnimationSettings
            location: root.kwinrcUrl
            category: "KDE"
        }
        Settings {
            id: bootstrapUnit
            location: root.bootstrapUnitUrl
            category: "Unit"
        }
        Settings {
            id: bootstrapUnitService
            location: root.bootstrapUnitUrl
            category: "Service"
        }
        DBusCall {
            id: nativeKeysCall
            service: "org.kde.kglobalaccel"
            path: "/kglobalaccel"
            dbusInterface: "org.kde.KGlobalAccel"
            method: "shortcutKeys"
            arguments: [ root.currentActionId ]
            onFinished: function (reply) { root.onNativeKeys(reply) }
            onFailed: root.onNativeKeysFailed()
        }
        DBusCall {
            id: nativeClearCall
            service: "org.kde.kglobalaccel"
            path: "/kglobalaccel"
            dbusInterface: "org.kde.KGlobalAccel"
            method: "setForeignShortcut"
            arguments: [ root.currentActionId, root.clearShortcuts ]
            onFinished: root.onNativeClearFinished()
            onFailed: root.onNativeClearFailed()
        }
        DBusCall {
            id: systemdReloadCall
            service: "org.freedesktop.systemd1"
            path: "/org/freedesktop/systemd1"
            dbusInterface: "org.freedesktop.systemd1.Manager"
            method: "Reload"
            onFinished: root.onSystemdReloadFinished()
            onFailed: root.onWatcherUnavailable("Reload falló")
        }
        DBusCall {
            id: systemdStartCall
            service: "org.freedesktop.systemd1"
            path: "/org/freedesktop/systemd1"
            dbusInterface: "org.freedesktop.systemd1.Manager"
            method: "StartUnit"
            arguments: [ root.scriptId + "-bootstrap.service", "replace" ]
            onFinished: root.onSystemdBootstrapFinished()
            onFailed: root.onWatcherUnavailable("StartUnit falló")
        }
        Timer {
            id: bootstrapTimeout
            interval: 15000
            repeat: false
            onTriggered: {
                if (!root.bootstrapFinished) {
                    root.warn("tiempo de espera agotado durante el aprovisionamiento inicial.")
                    root.bootstrapError = true
                    root.completeBootstrap(false)
                }
            }
        }
        Timer {
            id: bootstrapRetryTimer
            interval: 200
            repeat: false
            onTriggered: {
                if (root.bootstrapFinished)
                    return
                if (root.bootstrapRetryStage === "clear")
                    root.nativeClearCall.call()
                else
                    root.nativeKeysCall.call()
            }
        }
        Timer {
            id: watcherVerifyTimer
            interval: 3000
            repeat: false
            onTriggered: {
                if (!root.watcherInstalled()) {
                    root.warn("el vigilante de restauración aún no confirmó su instalación; se reintentará en la próxima carga.")
                }
            }
        }

        // Meta+Z: selector for the active window. Gated by shortcutsReady so
        // it is not registered until the packaged bootstrap frees the native
        // arrow shortcuts.
        Instantiator {
            active: root.shortcutsReady
            model: 1

            delegate: ShortcutHandler {
                name: "Dinamic Win11 Tiling: Show snap layouts"
                text: "Dinamic Win11 Tiling: Show snap layouts"
                sequence: "Meta+Z"
                onActivated: root.dispatch("shortcut")
            }
        }

        // Super+arrow: directional window transitions (sections 6.1 / 6.4).
        Instantiator {
            active: root.shortcutsReady
            model: root.transitionKeys

            delegate: ShortcutHandler {
                required property var modelData
                name: "Dinamic Win11 Tiling: Move window " + modelData.label
                text: name
                sequence: modelData.seq
                onActivated: root.dispatch("transition", { direction: modelData.key })
            }
        }

        // Super+Shift+arrow: tiling resize with adjacent windows (section 6.5).
        Instantiator {
            active: root.shortcutsReady
            model: root.resizeKeys

            delegate: ShortcutHandler {
                required property var modelData
                name: "Dinamic Win11 Tiling: Resize window " + modelData.label
                text: name
                sequence: modelData.seq
                onActivated: root.dispatch("resizeKey", { direction: modelData.key })
            }
        }

        // Picker keys, registered only while the picker is open.
        Instantiator {
            active: root.shortcutsReady && root.pickerVisible
            model: root.pickerKeys

            delegate: ShortcutHandler {
                required property var modelData
                name: "Dinamic Win11 Tiling: Picker " + modelData.seq
                text: name
                sequence: modelData.seq
                onActivated: root.dispatch("pickerKey", { key: modelData.key })
            }
        }

        // Snap Assist digits 1..6, registered only while assist is open.
        Instantiator {
            active: root.shortcutsReady && root.assistOpen
            model: ["1", "2", "3", "4", "5", "6"]

            delegate: ShortcutHandler {
                required property var modelData
                name: "Dinamic Win11 Tiling: Assist " + modelData
                text: name
                sequence: modelData
                onActivated: root.dispatch("assistDigit", { index: Number(modelData) - 1 })
            }
        }

        // Escape closes the assist or the picker.
        Instantiator {
            active: root.shortcutsReady && (root.pickerVisible || root.assistOpen)
            model: 1

            delegate: ShortcutHandler {
                name: "Dinamic Win11 Tiling: Close overlay"
                text: "Dinamic Win11 Tiling: Close overlay"
                sequence: "Escape"
                onActivated: root.dispatch("dismiss")
            }
        }

        Timer {
            id: dragPollTimer
            interval: 16
            repeat: true
            running: root.dragVisible
            onTriggered: root.dispatch("dragTick")
        }

        Timer {
            id: resizePollTimer
            interval: 16
            repeat: true
            running: root.resizeActive
            onTriggered: root.dispatch("resizeTick", {
                window: root.resizeSession ? root.resizeSession.window : null
            })
        }

        Timer {
            id: hoverPollTimer
            interval: 50
            repeat: true
            running: root.hoverEnabled || root.pickerVisible
            onTriggered: root.dispatch("hoverTick")
        }

        Timer {
            id: hoverDwellTimer
            interval: root.hoverDelay
            repeat: false
            onTriggered: root.dispatch("dwell")
        }

        Timer {
            id: pickerLeaveTimer
            interval: 400
            repeat: false
            onTriggered: root.dispatch("leaveElapsed")
        }

        Timer {
            id: settleTimer
            interval: 300
            repeat: false
            onTriggered: root.dispatch("settleElapsed")
        }

        Timer {
            id: assistRefreshTimer
            interval: 200
            repeat: false
            onTriggered: root.refreshAssist()
        }

        Timer {
            id: limitHintTimer
            interval: 600
            repeat: false
            onTriggered: root.clearLimitHint()
        }

        Timer {
            id: settleRetryTimer
            interval: 50
            repeat: false
            onTriggered: root.dispatch("settleElapsed")
        }

        Timer {
            id: geometryAnimTimer
            interval: 16
            repeat: true
            running: root.geometryAnimations.length > 0
            onTriggered: root.geometryAnimationTick()
        }

        Timer {
            id: reassertTimer
            interval: 100
            repeat: true
            running: root.pendingWrites.length > 0
            onTriggered: root.reassertTick()
        }

        Timer {
            id: rememberedOpenTimer
            interval: 50
            repeat: true
            running: root.rememberedQueue.length > 0
            onTriggered: root.processRememberedQueue()
        }
    }
}
