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
    // on the dialog, so clicks on LayoutCard never reach its MouseArea.
    assert.match(mainQml, /PlasmaCore\.Dialog\s*\{/);
    assert.doesNotMatch(mainQml, /^\s*outputOnly\s*:\s*true\b/m);
    assert.match(mainQml, /^\s*outputOnly\s*:\s*false\b/m);
});

test("auxiliary preview and limit-hint overlays stay input-transparent", () => {
    const transparentOverlays = mainQml.match(/Qt\.WindowTransparentForInput/g) || [];
    assert.ok(transparentOverlays.length >= 2,
        "previewOverlay and limitHintOverlay must keep WindowTransparentForInput");
});
