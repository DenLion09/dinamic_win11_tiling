// Unit tests for contents/code/logic.js (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs
    .readFileSync(new URL("../contents/code/logic.js", import.meta.url), "utf8")
    .replace(/^\s*\.pragma\s+library\s*/m, "");

const exported = [
    "LAYOUTS", "layoutAt", "layoutIndexOf", "zoneOf", "zoneIndexOf",
    "zoneRect", "zoneRectIn", "overlapArea", "pointInRect", "rectsNearlyEqual",
    "cardGrid", "cardOrigin", "bandSpan", "unfitZones", "cycleZone",
    "zoneOccupied", "emptyZones", "occupiesAnyZone", "clampNumber", "boolValue"
];

// Run in this realm (not a separate vm context) so objects/arrays returned
// by the logic share Node's prototypes and deepStrictEqual works normally.
vm.runInThisContext(`${source}\n;globalThis.__logic = { ${exported.join(", ")} };`, {
    filename: "contents/code/logic.js"
});
const Logic = globalThis.__logic;

const area = (x = 0, y = 0, width = 1920, height = 1033) => ({ x, y, width, height });

test("every layout tiles the unit square without gaps or overlaps", () => {
    const seen = new Set();
    for (const layout of Logic.LAYOUTS) {
        assert.ok(!seen.has(layout.id), `duplicate layout id ${layout.id}`);
        seen.add(layout.id);
        const zoneIds = new Set();
        let totalArea = 0;
        for (const z of layout.zones) {
            assert.ok(!zoneIds.has(z.id), `duplicate zone ${z.id} in ${layout.id}`);
            zoneIds.add(z.id);
            assert.ok(z.fx >= 0 && z.fy >= 0 && z.fw > 0 && z.fh > 0, `zone ${z.id} positive`);
            assert.ok(z.fx + z.fw <= 1 + 1e-9 && z.fy + z.fh <= 1 + 1e-9, `zone ${z.id} inside unit square`);
            totalArea += z.fw * z.fh;
        }
        assert.ok(Math.abs(totalArea - 1) < 1e-9, `${layout.id} covers the whole area (got ${totalArea})`);
        for (let i = 0; i < layout.zones.length; i++) {
            for (let j = i + 1; j < layout.zones.length; j++) {
                const a = layout.zones[i], b = layout.zones[j];
                const w = Math.min(a.fx + a.fw, b.fx + b.fw) - Math.max(a.fx, b.fx);
                const h = Math.min(a.fy + a.fh, b.fy + b.fh) - Math.max(a.fy, b.fy);
                assert.ok(w <= 1e-9 || h <= 1e-9, `${layout.id}: ${a.id} and ${b.id} must not overlap`);
            }
        }
    }
});

test("layout and zone lookups", () => {
    assert.equal(Logic.layoutAt(0).id, "halves");
    assert.equal(Logic.layoutAt(999).id, "focus");
    assert.equal(Logic.layoutAt(-5).id, "halves");
    assert.equal(Logic.layoutIndexOf("quarters"), 4);
    assert.equal(Logic.layoutIndexOf("missing"), -1);
    assert.equal(Logic.zoneOf(Logic.layoutIndexOf("quarters"), "bottomRight").fx, 0.5);
    assert.equal(Logic.zoneOf(0, "nope"), null);
    assert.equal(Logic.zoneIndexOf(1, "center"), 1);
    assert.equal(Logic.zoneIndexOf(0, "nope"), -1);
});

test("zoneRect matches the work area and applies the gap on every edge", () => {
    const halves = Logic.layoutAt(0);
    const a = area(0, 0, 1920, 1080);
    assert.deepEqual(Logic.zoneRect(a, halves.zones[0], 0), { x: 0, y: 0, width: 960, height: 1080 });
    assert.deepEqual(Logic.zoneRect(a, halves.zones[1], 0), { x: 960, y: 0, width: 960, height: 1080 });

    const g = Logic.zoneRect(a, halves.zones[0], 8);
    assert.deepEqual(g, { x: 8, y: 8, width: 944, height: 1064 });
    const gr = Logic.zoneRect(a, halves.zones[1], 8);
    assert.deepEqual(gr, { x: 968, y: 8, width: 944, height: 1064 });
    // 16 px between the two windows when each is inset by 8 px.
    assert.equal(gr.x - (g.x + g.width), 16);
});

test("zoneRect respects a non-zero screen origin (multi-monitor)", () => {
    const a = area(1920, 120, 1366, 768);
    const right = Logic.zoneOf(Logic.layoutIndexOf("halves"), "right");
    const r = Logic.zoneRect(a, right, 0);
    assert.deepEqual(r, { x: 1920 + 683, y: 120, width: 683, height: 768 });
});

test("zones stay pixel aligned and cover the whole work area on odd sizes", () => {
    const sizes = [[1366, 768], [1280, 720], [1920, 1033], [2559, 1400], [800, 600]];
    for (const [width, height] of sizes) {
        const a = area(13, 7, width, height);
        for (const layout of Logic.LAYOUTS) {
            const rects = layout.zones.map((z) => Logic.zoneRect(a, z, 0));
            let sum = 0;
            for (const r of rects) {
                sum += r.width * r.height;
                assert.ok(r.x >= a.x && r.y >= a.y, `${layout.id} inside left/top`);
                assert.ok(r.x + r.width <= a.x + width, `${layout.id} inside right`);
                assert.ok(r.y + r.height <= a.y + height, `${layout.id} inside bottom`);
            }
            assert.equal(sum, width * height, `${layout.id} covers ${width}x${height} without overlap`);
            for (let i = 0; i < rects.length; i++) {
                for (let j = i + 1; j < rects.length; j++) {
                    assert.ok(Logic.overlapArea(rects[i], rects[j]) === 0,
                        `${layout.id} rects ${i}/${j} overlap on ${width}x${height}`);
                }
            }
        }
    }
});

test("zoneRectIn keeps zone fractions relative to the card", () => {
    const z = Logic.zoneOf(Logic.layoutIndexOf("focus"), "center");
    assert.deepEqual(Logic.zoneRectIn(10, 20, 100, 60, z), { x: 35, y: 20, width: 50, height: 60 });
});

test("pointInRect, overlapArea and rectsNearlyEqual", () => {
    const r = { x: 10, y: 10, width: 100, height: 50 };
    assert.ok(Logic.pointInRect(10, 10, r));
    assert.ok(Logic.pointInRect(110, 60, r));
    assert.ok(!Logic.pointInRect(109, 61, r));
    assert.ok(Logic.pointInRect(8, 8, r, 2));
    assert.ok(!Logic.pointInRect(7, 8, r, 2));

    assert.equal(Logic.overlapArea(r, { x: 60, y: 30, width: 100, height: 100 }), 50 * 30);
    assert.equal(Logic.overlapArea(r, { x: 200, y: 200, width: 10, height: 10 }), 0);

    assert.ok(Logic.rectsNearlyEqual(r, { x: 11, y: 9.5, width: 100, height: 50 }, 1));
    assert.ok(!Logic.rectsNearlyEqual(r, { x: 12, y: 10, width: 100, height: 50 }, 1));
    assert.ok(!Logic.rectsNearlyEqual(r, null));
});

test("cardGrid lays cards in one row when they fit and balances otherwise", () => {
    assert.deepEqual(Logic.cardGrid(7, 1920, 116, 8, 48), { cols: 7, rows: 1 });
    assert.deepEqual(Logic.cardGrid(7, 700, 116, 8, 48), { cols: 4, rows: 2 });
    assert.deepEqual(Logic.cardGrid(1, 300, 116, 8, 48), { cols: 1, rows: 1 });
    // A very narrow screen still produces at least one column.
    assert.deepEqual(Logic.cardGrid(7, 100, 116, 8, 48), { cols: 1, rows: 7 });
});

test("cardOrigin centres a shorter last row", () => {
    const o0 = Logic.cardOrigin(0, 7, 4, 116, 64, 8);
    const o3 = Logic.cardOrigin(3, 7, 4, 116, 64, 8);
    const o4 = Logic.cardOrigin(4, 7, 4, 116, 64, 8);
    const o6 = Logic.cardOrigin(6, 7, 4, 116, 64, 8);
    assert.deepEqual(o0, { x: 0, y: 0 });
    assert.deepEqual(o3, { x: 3 * 124, y: 0 });
    // Last row has 3 cards: centred inside the 4-column width (496 px).
    assert.deepEqual(o4, { x: 62, y: 72 });
    assert.deepEqual(o6, { x: 62 + 2 * 124, y: 72 });
});

test("bandSpan is centred and clamped to the work area", () => {
    assert.deepEqual(Logic.bandSpan(0, 1920, 884, 60), { left: 458, right: 1462 });
    assert.deepEqual(Logic.bandSpan(0, 800, 884, 60), { left: 0, right: 800 });
    assert.deepEqual(Logic.bandSpan(1920, 1920, 884, 60), { left: 2378, right: 3382 });
});

test("unfitZones reports zones smaller than the window minimum", () => {
    const focus = Logic.layoutIndexOf("focus");
    const a = area(0, 0, 800, 600);
    assert.deepEqual(Logic.unfitZones(focus, a, 0, 250, 100), ["left", "right"]);
    assert.deepEqual(Logic.unfitZones(focus, a, 0, 100, 700), ["left", "center", "right"]);
    assert.deepEqual(Logic.unfitZones(focus, a, 0, 100, 100), []);
});

test("cycleZone wraps, honours the direction and skips unfit zones", () => {
    const halves = Logic.layoutIndexOf("halves");
    const thirds = Logic.layoutIndexOf("thirds");
    assert.equal(Logic.cycleZone(halves, "", 1), "left");
    assert.equal(Logic.cycleZone(halves, "", -1), "right");
    assert.equal(Logic.cycleZone(halves, "left", 1), "right");
    assert.equal(Logic.cycleZone(halves, "right", 1), "left");
    assert.equal(Logic.cycleZone(halves, "left", -1), "right");
    assert.equal(Logic.cycleZone(thirds, "left", 1, ["center"]), "right");
    assert.equal(Logic.cycleZone(thirds, "center", 1, ["center", "right"]), "left");
    assert.equal(Logic.cycleZone(thirds, "center", -1), "left");
    assert.equal(Logic.cycleZone(thirds, "left", 1, ["left", "center", "right"]), "left");
    assert.equal(Logic.cycleZone(thirds, "", -1, ["right"]), "center");
});

test("emptyZones and occupiesAnyZone drive Snap Assist", () => {
    const halves = Logic.layoutIndexOf("halves");
    const quarters = Logic.layoutIndexOf("quarters");
    const a = area(0, 0, 1920, 1080);
    const left = Logic.zoneRect(a, Logic.zoneOf(halves, "left"), 0);
    const right = Logic.zoneRect(a, Logic.zoneOf(halves, "right"), 0);

    assert.deepEqual(Logic.emptyZones(halves, a, 0, []).map((z) => z.id), ["left", "right"]);
    assert.deepEqual(Logic.emptyZones(halves, a, 0, [left]).map((z) => z.id), ["right"]);
    assert.deepEqual(Logic.emptyZones(halves, a, 0, [left, right]), []);
    assert.deepEqual(Logic.emptyZones(halves, a, 0, [left, right, { x: 0, y: 0, width: 100, height: 100 }]), []);

    // A floating window overlapping a zone only partially does not fill it.
    assert.deepEqual(Logic.emptyZones(halves, a, 0, [{ x: 0, y: 0, width: 400, height: 1080 }]).map((z) => z.id),
        ["left", "right"]);

    assert.equal(Logic.zoneOccupied([{ x: 0, y: 0, width: 768, height: 1080 }], left), false);
    assert.equal(Logic.zoneOccupied([{ x: 0, y: 0, width: 768, height: 1080 }], left, 0.75), true);

    const topLeft = Logic.zoneRect(a, Logic.zoneOf(quarters, "topLeft"), 0);
    assert.equal(Logic.occupiesAnyZone(quarters, a, 0, topLeft), true);
    assert.equal(Logic.occupiesAnyZone(halves, a, 0, topLeft), false);
});

test("emptyZones uses the gap-inset zone rects", () => {
    const halves = Logic.layoutIndexOf("halves");
    const a = area(0, 0, 1920, 1080);
    const leftGap = Logic.zoneRect(a, Logic.zoneOf(halves, "left"), 8);
    // Window snapped flush (as KWin quick tile would) still counts as filling
    // the gap-inset zone: the 8 px difference is far below the 15% slack.
    assert.deepEqual(Logic.emptyZones(halves, a, 8, [{ x: 0, y: 0, width: 960, height: 1080 }]).map((z) => z.id),
        ["right"]);
    assert.deepEqual(Logic.emptyZones(halves, a, 8, [leftGap]).map((z) => z.id), ["right"]);
});

test("clampNumber and boolValue coerce config values safely", () => {
    assert.equal(Logic.clampNumber(undefined, 4, 1, 7), 4);
    assert.equal(Logic.clampNumber("", 4, 1, 7), 4);
    assert.equal(Logic.clampNumber("abc", 4, 1, 7), 4);
    assert.equal(Logic.clampNumber("9", 4, 1, 7), 7);
    assert.equal(Logic.clampNumber(-2, 4, 1, 7), 1);
    assert.equal(Logic.clampNumber(3, 4, 1, 7), 3);

    assert.equal(Logic.boolValue(undefined, true), true);
    assert.equal(Logic.boolValue(null, false), false);
    assert.equal(Logic.boolValue(true, false), true);
    assert.equal(Logic.boolValue(false, true), false);
    assert.equal(Logic.boolValue("true", false), true);
    assert.equal(Logic.boolValue("TRUE", false), true);
    assert.equal(Logic.boolValue("false", true), false);
    assert.equal(Logic.boolValue("0", true), false);
    assert.equal(Logic.boolValue("1", false), true);
    assert.equal(Logic.boolValue("maybe", true), true);
});
