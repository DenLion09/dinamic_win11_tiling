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
