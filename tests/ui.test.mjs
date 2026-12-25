// Regression checks for the QML overlay contract (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const mainQml = fs.readFileSync(
    new URL("../contents/ui/main.qml", import.meta.url),
    "utf8"
);
const mainXml = fs.readFileSync(
    new URL("../contents/config/main.xml", import.meta.url),
    "utf8"
);
const configUi = fs.readFileSync(
    new URL("../contents/ui/config.ui", import.meta.url),
    "utf8"
);

test("picker PlasmaCore.Dialog accepts pointer input (not outputOnly)", () => {
    // On Plasma 6.3 Wayland, outputOnly: true sets WindowTransparentForInput
    // on the dialog and KWin skips it in the pointer hit-test, so clicks on
    // LayoutCard never reach its MouseArea.
    assert.match(mainQml, /PlasmaCore\.Dialog\s*\{/);
    assert.match(mainQml, /^\s*outputOnly\s*:\s*false\b/m);
});

test("auxiliary preview and limit-hint overlays are outputOnly dialogs", () => {
    // KWin's InternalWindow::hitTest ignores Qt::WindowTransparentForInput;
    // it only skips an internal window when its QWindow carries the
    // outputOnly property (plasmaquick Dialog exposes it). A plain
    // QuickWindow overlay sits on top of the picker and steals its pointer
    // events. Both overlays must therefore be outputOnly PlasmaCore.Dialogs.
    const outputOnlyDialogs = mainQml.match(/^\s*outputOnly\s*:\s*true\b/mg) || [];
    assert.ok(outputOnlyDialogs.length >= 2,
        "previewOverlay and limitHintOverlay must set outputOnly: true");
    assert.doesNotMatch(mainQml, /Qt\.WindowTransparentForInput/);
    for (const id of ["previewOverlay", "limitHintOverlay"]) {
        const re = new RegExp(
            `PlasmaCore\\.Dialog\\s*\\{\\s*id:\\s*${id}\\b[\\s\\S]*?\\boutputOnly:\\s*true\\b`);
        assert.match(mainQml, re,
            `${id} must be a PlasmaCore.Dialog with outputOnly: true`);
    }
});

test("snap/transition geometry animates and reasserts the exact target", () => {
    // Issue #11/#19: configurable OutCubic animation driven by a 16 ms timer,
    // interpolating with Logic.animationRect and finishing on the exact target
    // before the remaining R13 reassertion passes.
    assert.match(mainQml,
        /readonly property int geometryAnimationDuration:\s*Logic\.animationDuration\(\s*animationsEnabled,\s*kdeAnimationFactor\)/);
    assert.match(mainQml, /id:\s*geometryAnimTimer[\s\S]*?interval:\s*16\b/);
    assert.match(mainQml, /Logic\.animationRect\(a\.from, a\.to, t\)/);
    assert.match(mainQml, /function writeSnapGeometry\(window, rect, passes, animate\)/);
    assert.match(mainQml, /setFrameGeometry\(w, a\.to\)/);
    assert.match(mainQml, /queueReassert\(c\.window, c\.to, c\.passes\)/);
    assert.match(mainQml, /geometryAnimationDuration > 0/);
    // POST_SNAP must wait for animations and pending writes.
    assert.match(mainQml, /if \(hasPendingGeometry\(\)\)/);
});

test("animationsEnabled and KDE's AnimationDurationFactor configure window and selector timing", () => {
    assert.match(mainXml, /<entry name="animationsEnabled" type="Bool">[\s\S]*?<default>true<\/default>/);
    assert.match(configUi, /name="kcfg_animationsEnabled"[\s\S]*?<property name="checked">\s*<bool>true<\/bool>/);
    assert.match(mainQml,
        /readonly property bool animationsEnabled:\s*Logic\.boolValue\(readSetting\("animationsEnabled",\s*true\),\s*true\)/);
    assert.match(mainQml, /property real kdeAnimationFactor:\s*1\.0/);
    assert.match(mainQml, /kwinrcUrl:\s*joinUrl\(configBaseUrl,\s*"kwinrc"\)/);
    assert.match(mainQml,
        /Settings\s*\{\s*id:\s*kdeAnimationSettings\s*location:\s*root\.kwinrcUrl\s*category:\s*"KDE"/);
    const reload = mainQml.match(/function reloadKdeAnimationFactor\(\)[\s\S]*?\n    \}/);
    assert.ok(reload, "reloadKdeAnimationFactor must exist");
    assert.match(reload[0], /kdeAnimationSettings\.sync\(\)/);
    assert.match(reload[0], /kdeAnimationSettings\.value\("AnimationDurationFactor",\s*1\.0\)/);
    assert.match(reload[0], /Logic\.animationFactor\(/);
    const configChanged = mainQml.match(/function onConfigChanged\(\)[\s\S]*?\n    \}/);
    assert.ok(configChanged, "onConfigChanged must exist");
    assert.match(configChanged[0], /reloadKdeAnimationFactor\(\)/);
    const completed = mainQml.match(/Component\.onCompleted:\s*\{[\s\S]*?\n    \}/);
    assert.ok(completed, "Component.onCompleted must exist");
    assert.match(completed[0], /reloadKdeAnimationFactor\(\)/);
    // The selector slide uses the same effective duration and does not slide
    // when it resolves to 0 (disabled checkbox or KDE factor 0).
    assert.match(mainQml,
        /Behavior on y\s*\{\s*enabled:\s*root\.dragVisible && !root\.placeInstantly && root\.geometryAnimationDuration > 0\s*NumberAnimation\s*\{\s*duration:\s*root\.geometryAnimationDuration/);
});

test("mouse resize/drag geometry writes bypass animation", () => {
    const writeResize = mainQml.match(/function writeResizeGeometry[\s\S]*?\n    \}/);
    assert.ok(writeResize, "writeResizeGeometry must exist");
    assert.doesNotMatch(writeResize[0], /geometryAnimations|animationRect/);
    const finishResize = mainQml.match(/function finishResizeSession[\s\S]*?\n    \}/);
    assert.ok(finishResize, "finishResizeSession must exist");
    assert.match(finishResize[0], /writeSnapGeometry\(win, target, 2, false\)/);
});

test("remembered floating size persists per app and only captures floating windows", () => {
    // Issue #25: KWin itself does not persist geometry across close/reopen;
    // apps save their own size on close and scripts have no pre-close hook.
    // The script keeps its own last valid floating size per app in state.
    assert.match(mainQml,
        /rememberedIniUrl:\s*stateDirUrl\s*\+\s*"\/remembered-geometry\.ini"/);
    assert.match(mainQml,
        /Settings\s*\{\s*id:\s*rememberedState\s*location:\s*root\.rememberedIniUrl\s*category:\s*"remembered-size"/);
    const completed = mainQml.match(/Component\.onCompleted:\s*\{[\s\S]*?\n    \}/);
    assert.ok(completed, "Component.onCompleted must exist");
    assert.match(completed[0], /rememberedState\.sync\(\)/);
    assert.match(completed[0], /Logic\.parseRememberedSizes\(rememberedState\.value\("sizes",\s*"\{\}"\)\)/);
    assert.match(mainQml,
        /property var rememberedSizes:\s*\(\{\}\)/);
    assert.match(mainQml,
        /property var rememberedQueue:\s*\[\]/);
    const destroy = mainQml.match(/Component\.onDestruction:\s*\{[\s\S]*?\n    \}/);
    assert.ok(destroy, "Component.onDestruction must exist");
    assert.match(destroy[0], /rememberedQueue\s*=\s*\[\]/);

    const keyFor = mainQml.match(/function rememberedKeyFor\(window\)[\s\S]*?\n    \}/);
    assert.ok(keyFor, "rememberedKeyFor must exist");
    assert.match(keyFor[0], /Logic\.appIdentity\(/);
    assert.match(keyFor[0], /desktopFileName:\s*window\.desktopFileName/);
    assert.match(keyFor[0], /resourceClass:\s*window\.resourceClass/);
    assert.match(keyFor[0], /resourceName:\s*window\.resourceName/);

    const state = mainQml.match(/function windowGeometryState\(window\)[\s\S]*?\n    \}/);
    assert.ok(state, "windowGeometryState must exist");
    for (const field of [
        "normalWindow", "pid", "deleted", "minimized", "maximizeMode",
        "fullScreen", "tiled", "zoned", "suspended", "reservedMinimized", "busy"
    ]) {
        assert.match(state[0], new RegExp(`${field}:`), `state must expose ${field}`);
    }
    assert.match(state[0], /window\.tile !== null && window\.tile !== undefined/);
    assert.match(state[0], /hasPending\(window\)\s*\|\|\s*resizeActive/);
    assert.match(state[0], /zoned:\s*!!a/);
    assert.match(state[0], /suspended:\s*!!\(a && a\.suspended\)/);
    assert.match(state[0], /reservedMinimized:\s*!!\(a && a\.reservedMinimized\)/);

    const remember = mainQml.match(/function rememberFloatingSize\(window, rect\)[\s\S]*?\n    \}/);
    assert.ok(remember, "rememberFloatingSize must exist");
    assert.match(remember[0],
        /Logic\.rememberWindowSize\(rememberedSizes, key, plainRect\(source\),\s*windowGeometryState\(window\)\)/);
    assert.match(remember[0], /if \(next === rememberedSizes\) return false/);
    assert.match(remember[0], /rememberedSizes = next/);
    assert.match(remember[0],
        /rememberedState\.setValue\("sizes",\s*Logic\.serializeRememberedSizes\(rememberedSizes\)\)/);
    assert.match(remember[0], /rememberedState\.sync\(\)/);

    // User moves/resizes capture only when they leave the window floating;
    // zoned/suspended/maximized/fullscreen/minimized states are filtered in
    // Logic.isRememberableWindowState.
    assert.match(mainQml,
        /case "moveFinished":[\s\S]*?rememberFloatingSize\(payload\.window\)[\s\S]*?break/);
    // New windows are queued after windowAdded; the queue never touches
    // snapped/maximized/fullscreen/native-tiled/minimized windows.
    assert.match(mainQml,
        /case "windowAdded":\s*connectWindow\(payload\.window\)\s*enqueueRememberedWindow\(payload\.window\)/);
    const queue = mainQml.match(/function processRememberedQueue\(\)[\s\S]*?\n    \}/);
    assert.ok(queue, "processRememberedQueue must exist");
    assert.match(queue[0], /Logic\.assignmentOf\(assignments, w\)/);
    assert.match(queue[0], /w\.minimized \|\| w\.maximizeMode/);
    assert.match(queue[0], /w\.fullScreen/);
    assert.match(queue[0], /w\.tile !== null && w\.tile !== undefined/);
    assert.match(queue[0], /Logic\.rememberedSizeFor\(rememberedSizes, key\)/);
    assert.match(queue[0], /Logic\.rememberedWindowRect\(current, remembered, area, minFrameSize\(w\)\)/);
    assert.match(queue[0], /writeSnapGeometry\(w, target, 3, false\)/);
    assert.match(mainQml,
        /Timer\s*\{\s*id:\s*rememberedOpenTimer[\s\S]*?interval:\s*50\b[\s\S]*?running:\s*root\.rememberedQueue\.length > 0[\s\S]*?root\.processRememberedQueue\(\)/);
    // Closing a window drops its pending queue entry.
    const removed = mainQml.match(/function onWindowRemoved\(window\)[\s\S]*?\n    \}/);
    assert.ok(removed, "onWindowRemoved must exist");
    assert.match(removed[0], /forgetQueuedWindow\(window\)/);
    // Leaving suspension/minimization as a floating window is reevaluated.
    const suspended = mainQml.match(/function onWindowSuspendedChanged\(w, suspended\)[\s\S]*?\n    \}/);
    assert.ok(suspended, "onWindowSuspendedChanged must exist");
    assert.match(suspended[0], /if \(!a\)\s*\{[\s\S]*?if \(!suspended\) enqueueRememberedWindow\(w\)[\s\S]*?return/);
    const minimized = mainQml.match(/function onWindowMinimizedChanged\(w\)[\s\S]*?\n    \}/);
    assert.ok(minimized, "onWindowMinimizedChanged must exist");
    assert.match(minimized[0], /if \(!a\)\s*\{[\s\S]*?if \(!w\.minimized\) enqueueRememberedWindow\(w\)[\s\S]*?return/);

    // Snapping from a real floating window remembers restoreRect before the
    // ZONED assignment/write; restoreRect itself keeps its R5/R6 semantics.
    const snap = mainQml.match(/function applySnap\(window, layoutIndex, zoneId, opts\)[\s\S]*?\n    \}/);
    assert.ok(snap, "applySnap must exist");
    assert.match(snap[0], /var newRestoreRect = captureRestoreRect\(w, wa\)/);
    assert.match(snap[0],
        /rememberFloatingSize\(w, newRestoreRect\)[\s\S]*?assignments = assignments\.concat\(\[\{[\s\S]*?restoreRect: newRestoreRect/);
    assert.match(mainQml, /restoreRect:\s*newRestoreRect/);
    const unsnap = mainQml.match(/function unsnap\(window\)[\s\S]*?\n    \}/);
    assert.ok(unsnap, "unsnap must exist");
    assert.match(unsnap[0], /a\.restoreRect/);
    assert.match(unsnap[0], /writeSnapGeometry\(window, target, 2\)/);

    // Animations and R13 reassertion write slot geometry; they must never
    // capture it as a remembered floating size.
    for (const fn of ["writeSnapGeometry", "writeResizeGeometry", "geometryAnimationTick", "completeAllAnimations", "reassertTick"]) {
        const body = mainQml.match(new RegExp(`function ${fn}\\([^)]*\\)[\\s\\S]*?\\n    \\}`));
        assert.ok(body, `${fn} must exist`);
        assert.doesNotMatch(body[0], /rememberFloatingSize|rememberedState|rememberWindowSize/,
            `${fn} must not capture remembered size`);
    }
});

test("packaged install bootstraps native takeover and watcher from QML", () => {
    // Issue #12: a KDE Store package cannot run scripts/install.sh. On the
    // first load main.qml frees the native arrow shortcuts through
    // KGlobalAccel's D-Bus API, backs them up in the shared INI state file
    // and triggers the bundled watcher installer through systemd.
    assert.match(mainQml, /^import QtCore$/m);
    assert.match(mainQml, /property bool shortcutsReady:\s*false/);
    assert.match(mainQml, /readonly property string bootstrapIniUrl:.*bootstrap\.ini/);
    assert.match(mainQml, /readonly property string backupIniUrl:.*native-arrow-shortcuts\.ini/);
    assert.match(mainQml, /category:\s*"native-shortcuts"/);
    assert.match(mainQml, /replace\(\/ \/g,\s*"_"\)/);
    assert.match(mainQml,
        /parts\.push\(seq\[0\] \+ ":" \+ seq\[1\] \+ ":" \+ seq\[2\] \+ ":" \+ seq\[3\]\)/);
    assert.match(mainQml, /return parts\.join\(";"\)/);
    assert.match(mainQml,
        /existing === "__missing__"[\s\S]*?existing === "" && sequences\.length > 0/);
    assert.match(mainQml,
        /method:\s*"shortcutKeys"[\s\S]*?arguments:\s*\[\s*root\.currentActionId\s*\]/);
    assert.match(mainQml,
        /method:\s*"setForeignShortcut"[\s\S]*?arguments:\s*\[\s*root\.currentActionId,\s*root\.clearShortcuts\s*\]/);
    assert.match(mainQml, /bootstrapState\.setValue\("done",\s*"true"\)/);
    assert.match(mainQml, /bootstrapState\.setValue\("mode",\s*"takeover"\)/);
    assert.match(mainQml, /method:\s*"Reload"/);
    assert.match(mainQml,
        /method:\s*"StartUnit"[\s\S]*?scriptId \+ "-bootstrap\.service"/);
    assert.match(mainQml, /restore-watch\.sh/);
    assert.match(mainQml, /watcherState\.setValue\("installed",\s*"unsupported"\)/);

    // Hardened bootstrap (audit #17):
    // - the tool path travels in Environment= and ExecStart references it as
    //   ${VAR}, so QSettings never has to emit systemd quotes/backslashes;
    // - watcher installation is retried on every load until watcher.ini says
    //   installed=true (watcher=triggered no longer blocks retries);
    // - a partial native takeover keeps ShortcutHandlers off and retries.
    assert.match(mainQml,
        /var environment = Logic\.systemdEnvAssignment\(watcherToolVar, toolPath\)/);
    assert.match(mainQml, /var toolRef = Logic\.systemdExecVarRef\(watcherToolVar\)/);
    assert.match(mainQml, /bootstrapUnitService\.setValue\("Environment", environment\)/);
    assert.match(mainQml, /bootstrapUnitService\.setValue\("NoNewPrivileges", "yes"\)/);
    assert.match(mainQml, /bootstrapUnitService\.setValue\("UMask", "0077"\)/);
    assert.match(mainQml, /bootstrapUnitService\.setValue\("PrivateTmp", "yes"\)/);
    assert.match(mainQml,
        /bootstrapUnitService\.setValue\("ExecStart",\s*"\/bin\/bash "\s*\+\s*toolRef\s*\+\s*" install"\)/);
    assert.match(mainQml, /function watcherInstalled\(\)[\s\S]*?watcherState\.sync\(\)/);
    assert.match(mainQml, /function ensureWatcherInstall\(\)/);
    assert.doesNotMatch(mainQml, /value\("watcher",\s*"__missing__"\) === "triggered"/);
    const startBootstrap = mainQml.match(/function startBootstrap\(\)[\s\S]*?\n    \}/);
    assert.ok(startBootstrap, "startBootstrap must exist");
    assert.match(startBootstrap[0], /if \(done === "true"\)[\s\S]*?ensureWatcherInstall\(\)/);
    const completeBootstrap = mainQml.match(/function completeBootstrap\(success\)[\s\S]*?\n    \}/);
    assert.ok(completeBootstrap, "completeBootstrap must exist");
    assert.match(completeBootstrap[0],
        /if \(success && !bootstrapError\) \{[\s\S]*?shortcutsReady = true[\s\S]*?\} else \{[\s\S]*?shortcutsReady = false/);
    assert.match(completeBootstrap[0], /ensureWatcherInstall\(\)\s*$/m);
    assert.match(mainQml, /readonly property int bootstrapMaxRetries:\s*2/);
    assert.match(mainQml, /function retryNativeStep\(stage\)/);
    assert.match(mainQml, /if \(retryNativeStep\("query"\)\)/);
    assert.match(mainQml, /if \(retryNativeStep\("clear"\)\)/);
    assert.match(mainQml, /id:\s*bootstrapRetryTimer[\s\S]*?root\.nativeClearCall\.call\(\)/);
    assert.match(mainQml, /id:\s*bootstrapTimeout[\s\S]*?interval:\s*15000\b/);
    assert.match(mainQml, /id:\s*watcherVerifyTimer[\s\S]*?root\.watcherInstalled\(\)/);

    const completed = mainQml.match(/Component\.onCompleted: \{[\s\S]*?\n    \}/);
    assert.ok(completed, "Component.onCompleted must exist");
    assert.match(completed[0], /startBootstrap\(\)/);

    // Every ShortcutHandler must wait for shortcutsReady so the script's
    // actions are registered after the conflicting native actions are freed.
    const starts = [...mainQml.matchAll(/\n\s*Instantiator\s*\{/g)].map((m) => m.index);
    let shortcutInstantiators = 0;
    for (let i = 0; i < starts.length; i++) {
        const end = i + 1 < starts.length ? starts[i + 1] : mainQml.length;
        const block = mainQml.slice(starts[i], end);
        if (!/delegate:\s*ShortcutHandler/.test(block)) {
            continue;
        }
        shortcutInstantiators++;
        assert.match(block, /active:\s*root\.shortcutsReady/,
            "ShortcutHandler instantiators must be gated by shortcutsReady");
    }
    const shortcutHandlers = mainQml.match(/delegate:\s*ShortcutHandler/g) || [];
    assert.equal(shortcutInstantiators, shortcutHandlers.length);
    assert.ok(shortcutInstantiators >= 6);
});

test("scope-aware planning and suspended restores are wired in main.qml", () => {
    assert.match(mainQml,
        /Logic\.planSnap\(assignments, window, slot, mf, area, snapGap, scope\)/);
    assert.match(mainQml,
        /Logic\.planTransition\(assignments, w, direction, state, mf, area, snapGap, scope\)/);
    const restore = mainQml.match(/function maybeRestoreSuspended[\s\S]*?\n    \}/);
    assert.ok(restore, "maybeRestoreSuspended must exist");
    assert.match(restore[0], /Logic\.planSuspendedRestore\(assignments, w, area, snapGap\)/);
    assert.match(restore[0], /plan\.displacedReservations/);
    const minimized = mainQml.match(/function onWindowMinimizedChanged[\s\S]*?\n    \}/);
    assert.ok(minimized, "onWindowMinimizedChanged must exist");
    assert.match(minimized[0],
        /if \(a\.suspended \|\| w\.fullScreen \|\| w\.maximizeMode !== 0\)/);
});

test("efficiency contract: hover cache, resize dedupe, conditional reassert and card hit-test", () => {
    // SRS 6.8: skip the stackingOrder scan while cursor/state are unchanged,
    // dedupe resize ticks by cursor, write geometry on R13 only when it
    // differs, and transform card hit-tests once per tick via the selector.
    assert.match(mainQml, /function invalidateHoverPoll\(\)/);
    assert.match(mainQml, /if \(!hoverPollDirty[\s\S]*?hoverPollX === pos\.x/);
    assert.match(mainQml, /function hitTestCards\(pos\)[\s\S]*?base = selector\.mapToGlobal/);
    const resizeTick = mainQml.match(/function onResizeTick\(window\)[\s\S]*?\n    \}/);
    assert.ok(resizeTick, "onResizeTick must exist");
    assert.match(resizeTick[0], /s\.lastCursor[\s\S]*?return/);
    const reassert = mainQml.match(/function reassertTick\(\)[\s\S]*?\n    \}/);
    assert.ok(reassert, "reassertTick must exist");
    assert.match(reassert[0], /rectsNearlyEqual\(current, p\.rect, 0\.5\)/);
});

test("minFrameSize cache reuses per-window values and invalidates on lifecycle/session", () => {
    assert.match(mainQml, /property var minFrameCache: \[\]/);
    const lookup = mainQml.match(/function minFrameSize\(window\)[\s\S]*?\n    \}/);
    assert.ok(lookup, "minFrameSize must exist");
    assert.match(lookup[0], /minFrameCache\[i\]\.window === window/);
    assert.match(lookup[0], /minFrameCache = minFrameCache\.concat\(\[\{ window: window, value: value \}\]\)/);
    assert.match(lookup[0], /Logic\.normalizeMinFrame\(raw\)/);
    assert.match(lookup[0], /if \(!valid\) warnDefaultMinFrame\(window\)/);
    const warnDefault = mainQml.match(/function warnDefaultMinFrame\(window\)[\s\S]*?\n    \}/);
    assert.ok(warnDefault, "warnDefaultMinFrame must exist");
    assert.match(warnDefault[0], /warn\(/);
    assert.match(warnDefault[0], /Logic\.MIN_FRAME\.width/);
    assert.match(warnDefault[0], /Logic\.MIN_FRAME\.height/);
    const dimZones = mainQml.match(/function refreshDimZones\(window\)[\s\S]*?\n    \}/);
    assert.ok(dimZones, "refreshDimZones must exist");
    assert.match(dimZones[0],
        /Logic\.unfitZones\(i, activeArea, snapGap, minFrame\.width, minFrame\.height\)/);
    const clamp = mainQml.match(/function clampRectToArea\(rect, area, minFrame\)[\s\S]*?\n    \}/);
    assert.ok(clamp, "clampRectToArea must exist");
    assert.match(clamp[0], /Logic\.normalizeMinFrame\(minFrame\)/);
    const invalidate = mainQml.match(/function invalidateMinFrameCache\(window\)[\s\S]*?\n    \}/);
    assert.ok(invalidate, "invalidateMinFrameCache must exist");
    assert.match(invalidate[0], /minFrameCache = \[\]/);
    assert.match(invalidate[0], /minFrameCache = keep/);

    const connect = mainQml.match(/function connectWindow\(window\)[\s\S]*?\n    \}/);
    assert.ok(connect, "connectWindow must exist");
    assert.match(connect[0], /minSizeChanged/);
    assert.match(connect[0], /frameGeometryChanged/);
    assert.match(connect[0], /if \(root\.resizeActive \|\| root\.hasPending\(window\)\) return/);
    assert.match(connect[0], /root\.invalidateMinFrameCache\(window\)/);

    const removed = mainQml.match(/function onWindowRemoved\(window\)[\s\S]*?\n    \}/);
    assert.ok(removed, "onWindowRemoved must exist");
    assert.match(removed[0], /invalidateMinFrameCache\(window\)/);
    const started = mainQml.match(/function onResizeStarted\(window\)[\s\S]*?\n    \}/);
    assert.ok(started, "onResizeStarted must exist");
    assert.match(started[0], /invalidateMinFrameCache\(\)/);
    for (const fn of ["cancelResizeSession", "finishResizeSession"]) {
        const block = mainQml.match(new RegExp(`function ${fn}\\([^\\n]*\\)[\\s\\S]*?\\n    \\}`));
        assert.ok(block, `${fn} must exist`);
        assert.match(block[0], /invalidateMinFrameCache\(\)/);
    }
    for (const fn of ["onEnvironmentChanged", "onConfigChanged"]) {
        const block = mainQml.match(new RegExp(`function ${fn}\\(\\)[\\s\\S]*?\\n    \\}`));
        assert.ok(block, `${fn} must exist`);
        assert.match(block[0], /invalidateMinFrameCache\(\)/);
    }
    const destroyed = mainQml.match(/Component\.onDestruction[\s\S]*?\n    \}/);
    assert.ok(destroyed, "Component.onDestruction must exist");
    assert.match(destroyed[0], /minFrameCache = \[\]/);
});

test("animations are cancelled/retargeted and completed on environment changes", () => {
    const cancelPending = mainQml.match(/function cancelPending[\s\S]*?\n    \}/);
    assert.ok(cancelPending, "cancelPending must exist");
    assert.match(cancelPending[0], /geometryAnimations = keepAnim/);
    assert.match(mainQml, /function completeAllAnimations\(\)/);
    const env = mainQml.match(/function onEnvironmentChanged[\s\S]*?\n    \}/);
    assert.ok(env, "onEnvironmentChanged must exist");
    assert.match(env[0], /completeAllAnimations\(\)/);
    const destroyed = mainQml.match(/Component\.onDestruction[\s\S]*?\n    \}/);
    assert.ok(destroyed, "Component.onDestruction must exist");
    assert.match(destroyed[0], /geometryAnimations = \[\]/);
});

test("Snap Assist empty-zone shapes use a configurable visual inset", () => {
    assert.match(mainXml,
        /<entry name="assistZonePadding" type="Int">[\s\S]*?<default>6<\/default>[\s\S]*?<min>0<\/min>[\s\S]*?<max>24<\/max>/);
    assert.match(configUi,
        /name="kcfg_assistZonePadding"[\s\S]*?<property name="minimum"><number>0<\/number><\/property>[\s\S]*?<property name="maximum"><number>24<\/number><\/property>[\s\S]*?<property name="value"><number>6<\/number><\/property>/);
    assert.match(mainQml,
        /readonly property int assistZonePadding:\s*Logic\.clampNumber\(readSetting\("assistZonePadding",\s*6\),\s*6,\s*0,\s*24\)/);

    const zones = mainQml.match(/model:\s*root\.assistZones[\s\S]*?\/\/ Snap Assist cards/);
    assert.ok(zones, "assist zone Instantiator must exist");
    assert.match(zones[0],
        /readonly property var shapeRect:\s*Logic\.insetRect\(modelData\.rect,\s*root\.assistZonePadding\)/);
    assert.match(zones[0], /\bx:\s*shapeRect\.x\b/);
    assert.match(zones[0], /\by:\s*shapeRect\.y\b/);
    assert.match(zones[0], /width:\s*Math\.max\(1,\s*shapeRect\.width\)/);
    assert.match(zones[0], /height:\s*Math\.max\(1,\s*shapeRect\.height\)/);
    assert.doesNotMatch(zones[0], /\b(?:x|y):\s*modelData\.rect\.[xy]\b/);
    assert.doesNotMatch(zones[0],
        /(?:width|height):\s*Math\.max\(1,\s*modelData\.rect\.(?:width|height)\)/);
    // The shape window and its clickable area both shrink to the inset rect.
    assert.equal((zones[0].match(/anchors\.fill:\s*parent/g) || []).length, 2);

    // Cards stay anchored to the exact first empty zone, unaffected by padding.
    const cards = mainQml.match(/id:\s*assistCardsWindow[\s\S]*?visible:\s*root\.assistOpen/);
    assert.ok(cards, "assistCardsWindow must exist");
    assert.match(cards[0], /root\.assistZones\[0\]\.rect/);
    assert.doesNotMatch(cards[0], /assistZonePadding|insetRect|shapeRect/);

    // Planning, occupancy and snapping keep using snapGap and exact slot rects.
    assert.match(mainQml,
        /Logic\.emptyZones\(ctx\.layout, area, snapGap,\s*nonMinimizedRects\(ctx\.screen, ctx\.desktop\)\)/);
    assert.match(mainQml,
        /Logic\.planSnap\(assignments, window, slot, mf, area, snapGap, scope\)/);
    assert.doesNotMatch(mainQml, /Logic\.emptyZones\([^)]*assistZonePadding/);
});
