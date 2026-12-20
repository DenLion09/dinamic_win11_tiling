// Regression checks for the QML overlay contract (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const mainQml = fs.readFileSync(
    new URL("../contents/ui/main.qml", import.meta.url),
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
    // Issue #11: fixed 150 ms OutCubic animation driven by a 16 ms timer,
    // interpolating with Logic.animationRect and finishing on the exact target
    // before the remaining R13 reassertion passes.
    assert.match(mainQml, /geometryAnimationDuration:\s*150\b/);
    assert.match(mainQml, /id:\s*geometryAnimTimer[\s\S]*?interval:\s*16\b/);
    assert.match(mainQml, /Logic\.animationRect\(a\.from, a\.to, t\)/);
    assert.match(mainQml, /function writeSnapGeometry\(window, rect, passes, animate\)/);
    assert.match(mainQml, /setFrameGeometry\(w, a\.to\)/);
    assert.match(mainQml, /queueReassert\(c\.window, c\.to, c\.passes\)/);
    // POST_SNAP must wait for animations and pending writes.
    assert.match(mainQml, /if \(hasPendingGeometry\(\)\)/);
});

test("mouse resize/drag geometry writes bypass animation", () => {
    const writeResize = mainQml.match(/function writeResizeGeometry[\s\S]*?\n    \}/);
    assert.ok(writeResize, "writeResizeGeometry must exist");
    assert.doesNotMatch(writeResize[0], /geometryAnimations|animationRect/);
    const finishResize = mainQml.match(/function finishResizeSession[\s\S]*?\n    \}/);
    assert.ok(finishResize, "finishResizeSession must exist");
    assert.match(finishResize[0], /writeSnapGeometry\(win, target, 2, false\)/);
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
