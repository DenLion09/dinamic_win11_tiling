// Regression checks for migrating off the legacy win11-snap-overlay plugin
// (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const installSh = fs.readFileSync(
    new URL("../scripts/install.sh", import.meta.url),
    "utf8"
);
const nativeArrowsSh = fs.readFileSync(
    new URL("../scripts/native-arrows.sh", import.meta.url),
    "utf8"
);

test("install --replace-old clears legacy win11-snap-overlay shortcuts", () => {
    // The old plugin's actions stay autoloaded under the "kwin" component and
    // keep grabbing Esc/Return/arrows/digits unless their persisted keys are
    // neutralized and the live actions unregistered.
    assert.match(nativeArrowsSh, /LEGACY_ACTION_PREFIX="Windows 11 Snap Overlay:"/);
    assert.match(nativeArrowsSh, /^reset_legacy\(\) \{/m);
    assert.match(nativeArrowsSh, /unregister "kwin" "\$action"/);
    assert.match(installSh, /reset-legacy/);
});
