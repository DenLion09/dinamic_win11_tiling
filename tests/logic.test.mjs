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
    "zoneRect", "zoneRectIn", "insetRect", "overlapArea", "pointInRect", "rectsNearlyEqual",
    "SLOTS", "slotKey", "sameSlot", "slotAt", "slotOf", "slotRect",
    "slotsOverlap", "slotContains", "slotArea",
    "cardGrid", "cardOrigin", "bandSpan", "unfitZones", "cycleZone",
    "zoneOccupied", "emptyZones", "occupiesAnyZone", "isReservedMinimized",
    "postSnapDecision", "normalizeSlot", "assignmentOf", "minFrameOf",
    "MIN_FRAME", "normalizeMinFrame", "fitsSlot", "mapSlotInto", "planGroupSwap", "planSnap",
    "planSuspendedRestore",
    "slotState", "layoutZoneForSlot", "planTransition",
    "assignmentRect", "planResize", "mouseResizeEdges", "mouseResizeDeltas",
    "easeOutCubic", "animationRect",
    "BASE_ANIMATION_DURATION", "MAX_ANIMATION_DURATION",
    "animationFactor", "animationDuration",
    "clampNumber", "boolValue",
    "appIdentity", "validRememberedSize", "isRememberableWindowState",
    "rememberedSizeFor", "rememberWindowSize", "serializeRememberedSizes",
    "parseRememberedSizes", "rememberedWindowRect",
    "systemdEnvAssignment", "systemdExecVarRef"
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

test("zones stay inside negative and mixed monitor origins with gaps", () => {
    const origins = [[-2560, 0], [-1920, -160], [1920, 120]];
    const sizes = [[1366, 768], [800, 600], [2559, 1400]];
    for (const [ox, oy] of origins) {
        for (const [w, h] of sizes) {
            const a = area(ox, oy, w, h);
            for (const layout of Logic.LAYOUTS) {
                const rects = layout.zones.map((z) => Logic.zoneRect(a, z, 6));
                for (const r of rects) {
                    assert.ok(r.x >= a.x && r.y >= a.y,
                        `${layout.id} inside left/top at ${ox},${oy} ${w}x${h}`);
                    assert.ok(r.x + r.width <= a.x + w && r.y + r.height <= a.y + h,
                        `${layout.id} inside right/bottom at ${ox},${oy} ${w}x${h}`);
                }
                for (let i = 0; i < rects.length; i++) {
                    for (let j = i + 1; j < rects.length; j++) {
                        assert.equal(Logic.overlapArea(rects[i], rects[j]), 0,
                            `${layout.id} overlapping zones at ${ox},${oy} ${w}x${h}`);
                    }
                }
            }
        }
    }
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

test("insetRect applies uniform visual padding and clamps tiny rects", () => {
    const r = { x: 10, y: 20, width: 100, height: 60 };
    assert.deepEqual(Logic.insetRect(r, 6), { x: 16, y: 26, width: 88, height: 48 });
    assert.deepEqual(Logic.insetRect(r, 0), r);
    assert.deepEqual(Logic.insetRect(r, -4), r);
    assert.deepEqual(Logic.insetRect(r, "nope"), r);
    assert.deepEqual(r, { x: 10, y: 20, width: 100, height: 60 });
    // Tiny rects keep a 1 px shape centred inside the original rect.
    assert.deepEqual(Logic.insetRect({ x: 10, y: 20, width: 5, height: 3 }, 6),
        { x: 12, y: 21, width: 1, height: 1 });
    assert.deepEqual(Logic.insetRect({ x: 5, y: 5, width: 1, height: 1 }, 6),
        { x: 5, y: 5, width: 1, height: 1 });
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
    assert.deepEqual(Logic.unfitZones(focus, area(0, 0, 600, 600), 0,
        Logic.MIN_FRAME.width, Logic.MIN_FRAME.height), ["left", "right"]);
});

test("minFrameOf falls back to the 175x133 default for missing or invalid providers", () => {
    assert.deepEqual(Logic.MIN_FRAME, { width: 175, height: 133 });
    assert.deepEqual(Logic.minFrameOf(null, {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf(undefined, {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf(() => null, {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf(() => ({ width: 0, height: 200 }), {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf(() => ({ width: NaN, height: 200 }), {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf(() => { throw new Error("boom"); }, {}, null), Logic.MIN_FRAME);
    assert.deepEqual(Logic.minFrameOf({ width: 300, height: 200 }, {}, null), { width: 300, height: 200 });
    assert.deepEqual(Logic.minFrameOf(() => ({ width: 250, height: 180 }), {}, null),
        { width: 250, height: 180 });
});

test("fitsSlot applies the default minimum instead of failing open", () => {
    const narrow = area(0, 0, 300, 266);
    const left = Logic.slotAt(0, 0, 6, 12);
    // 150x266 is narrower than the 175 px default minimum.
    assert.equal(Logic.fitsSlot({}, left, null, narrow, 0), false);
    assert.equal(Logic.fitsSlot({}, left, () => null, narrow, 0), false);
    // An explicit valid minimum still allows the small slot.
    assert.equal(Logic.fitsSlot({}, left, { width: 100, height: 100 }, narrow, 0), true);
    // The default does not reject normal slots on a 1080p screen.
    assert.equal(Logic.fitsSlot({}, left, null, area(0, 0, 1920, 1080), 0), true);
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

const slotIds = {
    "halves/left": "Lhalf", "halves/right": "Rhalf",
    "thirds/left": "Lthird", "thirds/center": "Cthird", "thirds/right": "Rthird",
    "leftWide/left": "Lwide", "leftWide/topRight": "RtopThird",
    "leftWide/bottomRight": "RbottomThird",
    "rightWide/right": "Rwide", "rightWide/topLeft": "LtopThird",
    "rightWide/bottomLeft": "LbottomThird",
    "quarters/topLeft": "TL", "quarters/topRight": "TR",
    "quarters/bottomLeft": "BL", "quarters/bottomRight": "BR",
    "rows/top": "Top", "rows/bottom": "Bottom",
    "focus/left": "Lquarter", "focus/center": "Cwide", "focus/right": "Rquarter"
};

test("the 20 canonical slots normalise every layout zone exactly once", () => {
    assert.equal(Logic.SLOTS.length, 20);
    const keys = new Set(Logic.SLOTS.map(Logic.slotKey));
    assert.equal(keys.size, 20);
    for (const layout of Logic.LAYOUTS) {
        for (const zone of layout.zones) {
            const slot = Logic.slotOf(Logic.layoutIndexOf(layout.id), zone.id);
            assert.equal(slot && slot.id, slotIds[`${layout.id}/${zone.id}`],
                `${layout.id}/${zone.id}`);
        }
    }
    assert.equal(Logic.slotOf(Logic.layoutIndexOf("halves"), "nope"), null);
    assert.equal(Logic.slotAt(0, 0, 5, 12), null);
    assert.equal(Logic.slotAt(0, 0, 6, 12).id, "Lhalf");
    assert.equal(Logic.slotKey(Logic.normalizeSlot("0,0,6,12")), "0,0,6,12");
    assert.equal(Logic.normalizeSlot("bad"), null);
});

test("slotRect matches zoneRect and slot overlap/containment are exact", () => {
    const a = area(0, 0, 1920, 1033);
    const left = Logic.slotOf(0, "left");
    const zone = Logic.zoneOf(0, "left");
    assert.deepEqual(Logic.slotRect(left, a, 8), Logic.zoneRect(a, zone, 8));
    assert.equal(Logic.slotRect(null, a, 0), null);

    assert.ok(Logic.sameSlot(left, Logic.slotOf(0, "left")));
    assert.ok(!Logic.sameSlot(left, null));
    assert.ok(Logic.slotsOverlap(Logic.slotAt(0, 0, 6, 12), Logic.slotAt(4, 0, 4, 12)));
    assert.ok(!Logic.slotsOverlap(Logic.slotAt(0, 0, 6, 12), Logic.slotAt(6, 0, 6, 12)));
    assert.ok(Logic.slotContains(Logic.slotAt(0, 0, 12, 6), Logic.slotAt(0, 0, 6, 6)));
    assert.ok(!Logic.slotContains(Logic.slotAt(0, 0, 6, 6), Logic.slotAt(0, 0, 12, 6)));
    assert.equal(Logic.slotArea(Logic.slotAt(0, 0, 6, 6)), 36);
});

function assignment(window, slotId, extra = {}) {
    const slot = Logic.SLOTS.find((s) => s.id === slotId);
    return { window, slot, rect: null, resized: false, restoreRect: null, ...extra };
}

test("planSnap assigns free slots, no-ops on the same slot and rejects unfit targets", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" };
    const plan = Logic.planSnap([], W, Logic.slotAt(0, 0, 6, 12), null, a, 0);
    assert.equal(plan.type, "assign");
    assert.deepEqual(plan.moves.map((m) => m.slot.id), ["Lhalf"]);
    assert.equal(plan.moves[0].window, W);

    const mine = assignment(W, "Lhalf");
    assert.equal(Logic.planSnap([mine], W, mine.slot, null, a, 0).type, "noop");

    // A suspended assignment (maximized/fullscreen) is not zoned: snapping
    // it back to the remembered slot is a first snap, not a no-op.
    const suspended = assignment(W, "Lhalf", { suspended: true, lastSlot: mine.slot });
    const reattach = Logic.planSnap([suspended], W, mine.slot, null, a, 0);
    assert.equal(reattach.type, "assign");
    assert.equal(reattach.previous, suspended);
    assert.equal(reattach.displacedReservations.length, 0);

    const tiny = { width: 1200, height: 500 };
    const rejected = Logic.planSnap([], W, Logic.slotAt(0, 0, 6, 12), tiny, a, 0);
    assert.deepEqual(rejected, { type: "reject", reason: "minFrame" });
    assert.deepEqual(Logic.planSnap([], W, null, null, a, 0), { type: "reject", reason: "slot" });

    // Moving a zoned window to a free slot releases its previous one.
    const moved = Logic.planSnap([mine], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(moved.type, "assign");
    assert.equal(moved.previous, mine);

    // Without a usable minFrame the default rejects a slot that is too small.
    const narrow = area(0, 0, 300, 266);
    assert.deepEqual(Logic.planSnap([], W, Logic.slotAt(0, 0, 6, 12), null, narrow, 0),
        { type: "reject", reason: "minFrame" });
});

test("planSnap swaps 1-to-1 when the occupant fits the vacated slot", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const w = assignment(W, "Lhalf", { restoreRect: { x: 1, y: 2, width: 3, height: 4 } });
    const x = assignment(X, "Rhalf");
    const plan = Logic.planSnap([w, x], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(plan.type, "swap");
    assert.equal(plan.moves.length, 2);
    assert.deepEqual(plan.moves.map((m) => [m.window.name, m.slot.id]), [["W", "Rhalf"], ["X", "Lhalf"]]);
    assert.equal(plan.moves[0].rect, undefined);
    // Pure: source assignments are untouched, restoreRect is not overwritten.
    assert.equal(w.slot.id, "Lhalf");
    assert.deepEqual(w.restoreRect, { x: 1, y: 2, width: 3, height: 4 });

    // If X does not fit the vacated slot, R4 falls back to evict.
    const bigX = (win) => (win === X ? { width: 1200, height: 1300 } : { width: 100, height: 100 });
    const ev = Logic.planSnap([w, x], W, Logic.slotAt(6, 0, 6, 12), bigX, a, 0);
    assert.equal(ev.type, "evict");
    assert.deepEqual(ev.evicted, [x]);

    // W must fit the target too: reject, nothing changes.
    const bigW = { width: 1200, height: 1300 };
    assert.equal(Logic.planSnap([w, x], W, Logic.slotAt(6, 0, 6, 12), bigW, a, 0).type, "reject");
});

test("planSnap evicts floating windows and conflicting occupants", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    // Floating W (no assignment, no S0) snapping onto an occupied slot: evict.
    const x = assignment(X, "Rhalf", { restoreRect: { x: 10, y: 10, width: 700, height: 500 } });
    const ev = Logic.planSnap([x], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(ev.type, "evict");
    assert.deepEqual(ev.evicted, [x]);
    assert.equal(ev.previous, null);

    // Several occupants that do not form a clean partition of the target:
    // Lwide is overlapped by Lthird + Cwide (sum exceeds the target).
    const w = assignment(W, "Rhalf");
    const lthird = assignment(X, "Lthird");
    const cwide = assignment(Y, "Cwide");
    const partial = Logic.planSnap([w, lthird, cwide], W, Logic.slotAt(0, 0, 8, 12), null, a, 0);
    assert.equal(partial.type, "evict");
    assert.equal(partial.evicted.length, 2);
    // Several occupants where one extends outside the target are never a
    // clean partition and cannot 1-to-1 swap.
    const w2 = assignment(W, "Rhalf");
    const wide = assignment(X, "Lwide");
    const topThird = assignment(Y, "LtopThird");
    const ev2 = Logic.planSnap([w2, wide, topThird], W, Logic.slotAt(0, 0, 6, 12), null, a, 0);
    assert.equal(ev2.type, "evict");
    assert.deepEqual(ev2.evicted, [wide, topThird]);
});

test("planSnap ignores and displaces minimized reservations", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const reserved = assignment(X, "Rhalf", { reservedMinimized: true });
    const plan = Logic.planSnap([reserved], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(plan.type, "assign");
    assert.deepEqual(plan.displacedReservations, [reserved]);
    assert.ok(Logic.isReservedMinimized(reserved));
    assert.ok(!Logic.isReservedMinimized(assignment(X, "Rhalf")));

    // A minimized reservation that does not overlap the target survives.
    const far = assignment(X, "Lhalf", { reservedMinimized: true });
    const p2 = Logic.planSnap([far], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(p2.type, "assign");
    assert.deepEqual(p2.displacedReservations, []);
});

test("block swap 1-to-N maps the subdivided target into the vacated slot and is reversible", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    // W in LEFT, RIGHT split into TR + BR -> W to RIGHT, TR->TL, BR->BL.
    const w = assignment(W, "Lhalf");
    const tr = assignment(X, "TR");
    const br = assignment(Y, "BR");
    const plan = Logic.planSnap([w, tr, br], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(plan.type, "blockSwap");
    assert.deepEqual(plan.moves.map((m) => [m.window.name, m.slot.id]),
        [["W", "Rhalf"], ["X", "TL"], ["Y", "BL"]]);

    // Reverse: W (now in RIGHT) swaps back with TL+BL in LEFT.
    const w2 = assignment(W, "Rhalf");
    const tl = assignment(X, "TL");
    const bl = assignment(Y, "BL");
    const back = Logic.planSnap([w2, tl, bl], W, Logic.slotAt(0, 0, 6, 12), null, a, 0);
    assert.equal(back.type, "blockSwap");
    assert.deepEqual(back.moves.map((m) => [m.window.name, m.slot.id]),
        [["W", "Lhalf"], ["X", "TR"], ["Y", "BR"]]);
});

test("block swap falls back to evict when the partition, mapping or fit fails", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };

    // Not a clean partition: only one quadrant of RIGHT (single occupant
    // with a canonical vacated slot would be a 1-to-1 swap, so W has none).
    const floating = { name: "F" };
    const tr = assignment(X, "TR");
    const ev1 = Logic.planSnap([tr], floating, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(ev1.type, "evict");

    // Resized occupant disqualifies the block swap (W in LEFT, target RIGHT
    // split into TR + BR, but BR is resized).
    const w = assignment(W, "Lhalf");
    const brResized = assignment(Y, "BR", { resized: true, rect: { x: 970, y: 540, width: 900, height: 500 } });
    const evResized = Logic.planSnap([w, tr, brResized], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(evResized.type, "evict");
    assert.equal(evResized.evicted.length, 2);

    // Clean partition whose relative projection does not land on canonical
    // slots: target Lwide split into LtopThird + LbottomThird + Cthird maps
    // onto S0=Top as 6x3 / 6x3 / 3x12 (none canonical).
    const wTop = assignment(W, "Top");
    const tl3 = assignment(X, "LtopThird");
    const bl3 = assignment(Y, "LbottomThird");
    const c3 = assignment({ name: "Z" }, "Cthird");
    const evMap = Logic.planSnap([wTop, tl3, bl3, c3], W, Logic.slotAt(0, 0, 8, 12), null, a, 0);
    assert.equal(evMap.type, "evict");
    assert.equal(evMap.evicted.length, 3);

    // Mapped sub-slot violates the occupant's minFrame.
    const mf = (win) => (win === Y ? { width: 1000, height: 700 } : { width: 100, height: 100 });
    const w2 = assignment(W, "Lhalf");
    const tr2 = assignment(X, "TR");
    const br2 = assignment(Y, "BR");
    assert.equal(Logic.planSnap([w2, tr2, br2], W, Logic.slotAt(6, 0, 6, 12), mf, a, 0).type, "evict");

    // Resized source window falls back to R4 too.
    const wResized = assignment(W, "Lhalf", { resized: true, rect: { x: 8, y: 8, width: 900, height: 1000 } });
    assert.equal(Logic.planSnap([wResized, tr2, br2], W, Logic.slotAt(6, 0, 6, 12), null, a, 0).type, "evict");

    // Directed helper returns null when the conditions do not hold.
    assert.equal(Logic.planGroupSwap([w2, tr2], W, Logic.slotAt(6, 0, 6, 12), null, a, 0), null);
    assert.equal(Logic.mapSlotInto(Logic.slotAt(0, 0, 4, 6), Logic.slotAt(0, 0, 8, 12), Logic.slotAt(0, 0, 12, 6)), null);
});

test("planSnap, block swap and transitions stay within screen/desktop scope", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    const scopeA = { screenName: "eDP-1", desktopId: "d1" };
    // X lives on another screen, same desktop.
    const xOther = assignment(X, "Rhalf", { screenName: "HDMI-1", desktopId: "d1" });
    const plan = Logic.planSnap([xOther], W, Logic.slotAt(6, 0, 6, 12), null, a, 0, scopeA);
    assert.equal(plan.type, "assign");
    assert.deepEqual(plan.moves.map((m) => [m.window.name, m.slot.id]), [["W", "Rhalf"]]);
    assert.deepEqual(plan.evicted, undefined);
    assert.deepEqual(plan.displacedReservations, []);

    // Another desktop on the same screen is also ignored, including its
    // minimized reservation (it must not be displaced).
    const xDesktop = assignment(X, "Rhalf", { screenName: "eDP-1", desktopId: "d2" });
    const reserved = assignment(Y, "Rhalf", {
        screenName: "eDP-1", desktopId: "d2", reservedMinimized: true
    });
    const p2 = Logic.planSnap([xDesktop, reserved], W, Logic.slotAt(6, 0, 6, 12), null, a, 0, scopeA);
    assert.equal(p2.type, "assign");
    assert.deepEqual(p2.displacedReservations, []);

    // 1-to-1 swap and block swap do not cross scopes.
    const w = assignment(W, "Lhalf", scopeA);
    const xRight = assignment(X, "Rhalf", { screenName: "HDMI-1", desktopId: "d1" });
    const noSwap = Logic.planSnap([w, xRight], W, Logic.slotAt(6, 0, 6, 12), null, a, 0, scopeA);
    assert.equal(noSwap.type, "assign");
    assert.equal(noSwap.previous, w);
    assert.deepEqual(noSwap.moves.map((m) => [m.window.name, m.slot.id]), [["W", "Rhalf"]]);

    const tr = assignment(X, "TR", { screenName: "HDMI-1", desktopId: "d1" });
    const br = assignment(Y, "BR", { screenName: "HDMI-1", desktopId: "d1" });
    assert.equal(Logic.planGroupSwap([w, tr, br], W, Logic.slotAt(6, 0, 6, 12), null, a, 0, scopeA), null);
    const noBlock = Logic.planSnap([w, tr, br], W, Logic.slotAt(6, 0, 6, 12), null, a, 0, scopeA);
    assert.equal(noBlock.type, "assign");

    // Without an explicit scope, the focused assignment's scope is derived.
    const derived = Logic.planSnap([w, xRight], W, Logic.slotAt(6, 0, 6, 12), null, a, 0);
    assert.equal(derived.type, "assign");

    // Transitions forward the explicit scope too (floating W has no assignment).
    const target = Logic.slotOf(0, "right");
    const transition = Logic.planTransition([xRight], W, "right", "FLOATING",
        null, a, 0, scopeA);
    assert.equal(transition.type, "assign");
    assert.equal(transition.targetSlot.id, target.id);
    assert.equal(transition.moves[0].window, W);
});

test("planSuspendedRestore reattaches without overlap and detaches busy slots", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" }, Z = { name: "Z" };
    const scope = { screenName: "eDP-1", desktopId: "d1" };
    const lastSlot = Logic.SLOTS.find((s) => s.id === "Lhalf");

    assert.deepEqual(Logic.planSuspendedRestore([], W, a, 0), { type: "none" });
    const live = assignment(W, "Lhalf", scope);
    assert.deepEqual(Logic.planSuspendedRestore([live], W, a, 0), { type: "none" });

    const suspended = assignment(W, "Lhalf", {
        ...scope, suspended: true, lastSlot
    });
    // No overlaps: reattach to lastSlot.
    const free = Logic.planSuspendedRestore([suspended], W, a, 0);
    assert.equal(free.type, "reattach");
    assert.equal(free.slot.id, "Lhalf");
    assert.deepEqual(free.displacedReservations, []);
    assert.equal(suspended.suspended, true, "planner must remain pure");

    // An overlapping minimized reservation in the same scope is displaced
    // instead of blocking or later overlapping the reattached window.
    const reserved = assignment(X, "Lhalf", { ...scope, reservedMinimized: true });
    const withReservation = Logic.planSuspendedRestore([suspended, reserved], W, a, 0);
    assert.equal(withReservation.type, "reattach");
    assert.deepEqual(withReservation.displacedReservations, [reserved]);

    // Reservations/suspended assignments from another scope do not interfere.
    const otherReserved = assignment(Y, "Lhalf", {
        screenName: "HDMI-1", desktopId: "d1", reservedMinimized: true
    });
    const otherSuspended = assignment(Z, "Lhalf", {
        screenName: "eDP-1", desktopId: "d2", suspended: true, lastSlot
    });
    const ignored = Logic.planSuspendedRestore(
        [suspended, otherReserved, otherSuspended], W, a, 0);
    assert.equal(ignored.type, "reattach");
    assert.deepEqual(ignored.displacedReservations, []);

    // A visible same-scope occupant blocks reattachment and detaches W.
    const occupant = assignment(X, "Lhalf", scope);
    const blocked = Logic.planSuspendedRestore([suspended, occupant], W, a, 0);
    assert.equal(blocked.type, "detach");
    assert.equal(blocked.assignment, suspended);

    // Missing/invalid lastSlot also detaches.
    const noLast = assignment(W, "Lhalf", { ...scope, suspended: true, lastSlot: null });
    assert.equal(Logic.planSuspendedRestore([noLast], W, a, 0).type, "detach");
});

test("postSnapDecision picks KRunner alone, gaps menu with more windows, never without a first snap", () => {
    const W = { name: "W" }, X = { name: "X" };
    const e = { screenName: "eDP-1", desktopId: "d1", desktop: 0 };
    const win = (w, extra = {}) => ({ window: w, screenName: "eDP-1", desktopId: "d1", ...extra });
    const empty = [{ id: "right" }];
    const base = { snapAssist: true, finderOnAlone: true, screenName: "eDP-1", desktopId: "d1" };

    assert.equal(Logic.postSnapDecision(W, [win(W)], empty, base, false), "none");
    assert.equal(Logic.postSnapDecision(W, [win(W)], empty, base, true), "finder");
    assert.equal(Logic.postSnapDecision(W, [win(W)], empty, { ...base, finderOnAlone: false }, true), "none");
    // Minimized windows still count as open windows.
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X, { minimized: true })], empty, base, true), "gaps");
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X)], empty, { ...base, snapAssist: false }, true), "none");
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X)], [], base, true), "none");
    // Other monitor/desktop windows do not count; overlays/panels do not count.
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X, { screenName: "HDMI-1" })], empty, base, true), "finder");
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X, { desktopId: "d2" })], empty, base, true), "finder");
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X, { onAllDesktops: true })], empty, base, true), "gaps");
    assert.equal(Logic.postSnapDecision(W, [win(W), win(X, { isUserWindow: false })], empty, base, true), "finder");
    // The snapped window is counted even if the caller omits it from the list.
    assert.equal(Logic.postSnapDecision(W, [win(X, { desktopId: "d2" })], empty, base, true), "finder");
    assert.equal(Logic.postSnapDecision(W, [], empty, base, true), "finder");
});

test("slotState and layoutZoneForSlot map canonical slots to states and layouts", () => {
    assert.equal(Logic.slotState(Logic.slotOf(0, "left")), "LEFT");
    assert.equal(Logic.slotState(Logic.slotOf(0, "right")), "RIGHT");
    assert.equal(Logic.slotState(Logic.slotOf(Logic.layoutIndexOf("rows"), "top")), "TOP");
    assert.equal(Logic.slotState(Logic.slotOf(Logic.layoutIndexOf("rows"), "bottom")), "BOTTOM");
    for (const [layout, zone, state] of [
        ["quarters", "topLeft", "TL"], ["quarters", "topRight", "TR"],
        ["quarters", "bottomLeft", "BL"], ["quarters", "bottomRight", "BR"]
    ]) {
        assert.equal(Logic.slotState(Logic.slotOf(Logic.layoutIndexOf(layout), zone)), state);
    }
    // Non-basic slots (only through the action bar) have no basic state.
    for (const [layout, zone] of [["thirds", "left"], ["focus", "center"], ["leftWide", "left"]]) {
        assert.equal(Logic.slotState(Logic.slotOf(Logic.layoutIndexOf(layout), zone)), null);
    }
    assert.equal(Logic.slotState("0,0,0,0"), null);

    assert.deepEqual(Logic.layoutZoneForSlot(Logic.slotAt(0, 0, 6, 12)),
        { layout: Logic.layoutIndexOf("halves"), zone: "left" });
    assert.deepEqual(Logic.layoutZoneForSlot(Logic.slotAt(6, 0, 6, 6)),
        { layout: Logic.layoutIndexOf("quarters"), zone: "topRight" });
    assert.deepEqual(Logic.layoutZoneForSlot(Logic.slotAt(0, 0, 12, 6)),
        { layout: Logic.layoutIndexOf("rows"), zone: "top" });
    assert.equal(Logic.layoutZoneForSlot(null), null);
});

const transitionTable = {
    FLOATING:  { left: "Lhalf", right: "Rhalf", up: "@MAXIMIZED", down: "@MINIMIZED" },
    MAXIMIZED: { left: "Lhalf", right: "Rhalf", up: "Top", down: "@FLOATING" },
    LEFT:      { left: null, right: "Rhalf", up: "TL", down: "BL" },
    RIGHT:     { left: "Lhalf", right: null, up: "TR", down: "BR" },
    TOP:       { left: "TL", right: "TR", up: "@MAXIMIZED", down: "Bottom" },
    BOTTOM:    { left: "BL", right: "BR", up: "Top", down: "@FLOATING" },
    TL:        { left: "Lhalf", right: "TR", up: "Top", down: "BL" },
    TR:        { left: "TL", right: "Rhalf", up: "Top", down: "BR" },
    BL:        { left: "Lhalf", right: "BR", up: "TL", down: "Bottom" },
    BR:        { left: "BL", right: "Rhalf", up: "TR", down: "Bottom" },
    CUSTOM:    { left: null, right: null, up: "@MAXIMIZED", down: "@FLOATING" }
};
const stateSlotId = {
    LEFT: "Lhalf", RIGHT: "Rhalf", TOP: "Top", BOTTOM: "Bottom",
    TL: "TL", TR: "TR", BL: "BL", BR: "BR"
};

test("the directional transition table matches section 6.1 for every state and direction", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" };
    for (const [state, row] of Object.entries(transitionTable)) {
        for (const dir of ["left", "right", "up", "down"]) {
            const expected = row[dir];
            const label = `${state} ${dir}`;
            if (state === "FLOATING") {
                // No assignment: floating transitions.
                const plan = Logic.planTransition([], W, dir, state, null, a, 0);
                if (expected === "@MAXIMIZED") assert.equal(plan.type, "maximize", label);
                else if (expected === "@MINIMIZED") assert.equal(plan.type, "minimize", label);
                else assert.equal(plan.moves[0].slot.id, expected, label);
                continue;
            }
            let list;
            if (state === "MAXIMIZED") {
                const suspended = assignment(W, "Lhalf", { suspended: true, lastSlot: Logic.slotAt(0, 0, 6, 12) });
                list = [suspended];
            } else if (state === "CUSTOM") {
                list = [assignment(W, "Lthird")];
            } else {
                list = [assignment(W, stateSlotId[state])];
            }
            const plan = Logic.planTransition(list, W, dir, state, null, a, 0);
            if (expected === null) {
                assert.equal(plan.type, "noop", label);
                assert.equal(plan.reason, "noTransition", label);
            } else if (expected === "@MAXIMIZED") {
                assert.equal(plan.type, "maximize", label);
            } else if (expected === "@FLOATING") {
                assert.equal(plan.type, "unsnap", label);
            } else {
                assert.equal(plan.type, "assign", label);
                assert.equal(plan.moves[0].slot.id, expected, label);
                assert.equal(plan.targetSlot.id, expected, label);
                assert.equal(plan.from, state, label);
            }
        }
    }
    // Unknown direction or state.
    assert.deepEqual(Logic.planTransition([], W, "sideways", "FLOATING", null, a, 0),
        { type: "noop", reason: "direction" });
    assert.deepEqual(Logic.planTransition([], W, "left", "NOPE", null, a, 0),
        { type: "noop", reason: "state" });
    // A minimized reservation is not transitionable.
    const reserved = assignment(W, "Lhalf", { reservedMinimized: true });
    assert.deepEqual(Logic.planTransition([reserved], W, "right", null, null, a, 0),
        { type: "noop", reason: "minimized" });
    // State is derived from the assignment when omitted; slot objects work too.
    const inTR = assignment(W, "TR");
    assert.equal(Logic.planTransition([inTR], W, "down", null, null, a, 0).moves[0].slot.id, "BR");
    assert.equal(Logic.planTransition([inTR], W, "down", inTR.slot, null, a, 0).moves[0].slot.id, "BR");
    assert.equal(Logic.planTransition([], W, "down", null, null, a, 0).type, "minimize");
});

test("transitions swap 1-to-1 by default on an occupied destination (TR <-> BR)", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const w = assignment(W, "TR", { restoreRect: { x: 1, y: 2, width: 300, height: 200 } });
    const x = assignment(X, "BR");
    const down = Logic.planTransition([w, x], W, "down", null, null, a, 0);
    assert.equal(down.type, "swap");
    assert.deepEqual(down.moves.map((m) => [m.window.name, m.slot.id]), [["W", "BR"], ["X", "TR"]]);
    assert.equal(w.restoreRect.x, 1);
    assert.equal(w.slot.id, "TR");
    const up = Logic.planTransition([x, w], X, "up", null, null, a, 0);
    assert.equal(up.type, "swap");
    assert.deepEqual(up.moves.map((m) => [m.window.name, m.slot.id]), [["X", "TR"], ["W", "BR"]]);
});

test("transitions perform the 1-to-N block swap and fall back to evict", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    const w = assignment(W, "Lhalf");
    const tr = assignment(X, "TR");
    const br = assignment(Y, "BR");
    const plan = Logic.planTransition([w, tr, br], W, "right", null, null, a, 0);
    assert.equal(plan.type, "blockSwap");
    assert.deepEqual(plan.moves.map((m) => [m.window.name, m.slot.id]),
        [["W", "Rhalf"], ["X", "TL"], ["Y", "BL"]]);

    const w2 = assignment(W, "Rhalf");
    const tl = assignment(X, "TL");
    const bl = assignment(Y, "BL");
    const back = Logic.planTransition([w2, tl, bl], W, "left", null, null, a, 0);
    assert.equal(back.type, "blockSwap");
    assert.deepEqual(back.moves.map((m) => [m.window.name, m.slot.id]),
        [["W", "Lhalf"], ["X", "TR"], ["Y", "BR"]]);

    // A resized occupant prevents the block swap: R4 fallback evicts.
    const brResized = assignment(Y, "BR", { resized: true, rect: { x: 970, y: 540, width: 900, height: 500 } });
    const ev = Logic.planTransition([assignment(W, "Lhalf"), assignment(X, "TR"), brResized],
        W, "right", null, null, a, 0);
    assert.equal(ev.type, "evict");
    assert.equal(ev.evicted.length, 2);
});

test("transitions from MAXIMIZED snap or restore and evict occupied targets", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const suspended = assignment(W, "Lhalf", { suspended: true, lastSlot: Logic.slotAt(0, 0, 6, 12) });
    const right = Logic.planTransition([suspended], W, "right", "MAXIMIZED", null, a, 0);
    assert.equal(right.type, "assign");
    assert.equal(right.previous, suspended);
    const down = Logic.planTransition([suspended], W, "down", "MAXIMIZED", null, a, 0);
    assert.deepEqual(down, { type: "unsnap", window: W, from: "MAXIMIZED" });

    // Occupied destination from MAXIMIZED: no S0 swap, R4 evict.
    const x = assignment(X, "Rhalf");
    const occupied = Logic.planTransition([suspended, x], W, "right", "MAXIMIZED", null, a, 0);
    assert.equal(occupied.type, "evict");
    assert.deepEqual(occupied.evicted, [x]);
    // A maximized floating window (no assignment) snaps as a fresh assign.
    const fresh = Logic.planTransition([], W, "left", "MAXIMIZED", null, a, 0);
    assert.equal(fresh.type, "assign");
    assert.equal(fresh.moves[0].slot.id, "Lhalf");
});

test("assignmentRect uses the custom rect when resized and the slot rect otherwise", () => {
    const a = area(0, 0, 1920, 1080);
    const plain = assignment({ name: "W" }, "Lhalf");
    assert.deepEqual(Logic.assignmentRect(plain, a, 0), { x: 0, y: 0, width: 960, height: 1080 });
    assert.deepEqual(Logic.assignmentRect(plain, a, 8), { x: 8, y: 8, width: 944, height: 1064 });
    const custom = assignment({ name: "W" }, "Lhalf", { resized: true, rect: { x: 10, y: 20, width: 700, height: 500 } });
    assert.deepEqual(Logic.assignmentRect(custom, a, 8), { x: 10, y: 20, width: 700, height: 500 });
    assert.equal(Logic.assignmentRect(null, a, 0), null);
});

test("planResize grows a window into free space and clamps to the screen edge", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" };
    const w = assignment(W, "TL");
    const p = Logic.planResize([w], W, { right: 100 }, null, a, 0);
    assert.equal(p.type, "resize");
    assert.equal(p.limited, false);
    assert.deepEqual(p.rects, [{ window: W, rect: { x: 0, y: 0, width: 1060, height: 540 } }]);
    assert.equal(p.rects[0].window, W);
    assert.equal(p.applied.right, 100);
    assert.equal(p.focusedRect.width, 1060);
    // Source assignment untouched (pure).
    assert.equal(w.rect, null);
    assert.equal(w.resized, false);

    // Screen edge: LEFT (960 wide) can only grow 960.
    const p2 = Logic.planResize([assignment(W, "Lhalf")], W, { right: 2000 }, null, a, 0);
    assert.equal(p2.type, "resize");
    assert.equal(p2.applied.right, 960);
    assert.equal(p2.limited, true);
    assert.deepEqual(p2.reasons, [{ edge: "right", reason: "screen", windows: [] }]);
    assert.deepEqual(p2.focusedRect, { x: 0, y: 0, width: 1920, height: 1080 });

    // Blocked against the left screen edge: limited with applied 0.
    const pLeft = Logic.planResize([assignment(W, "Lhalf")], W, { left: 50 }, null, a, 0);
    assert.equal(pLeft.type, "noop");
    assert.equal(pLeft.applied.left, 0);
    assert.equal(pLeft.limited, true);
    assert.deepEqual(pLeft.reasons, [{ edge: "left", reason: "screen", windows: [] }]);
});

test("planResize pushes one or several adjacent windows and stops at their minFrame", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    const mf = { width: 900, height: 100 };

    const w = assignment(W, "Rhalf");
    const x = assignment(X, "Lhalf");
    const p = Logic.planResize([w, x], W, { left: 100 }, mf, a, 0);
    // X can only give 60 px before its minFrame: requested 100 is clipped.
    assert.equal(p.type, "resize");
    assert.equal(p.limited, true);
    assert.deepEqual(p.rects, [
        { window: W, rect: { x: 900, y: 0, width: 1020, height: 1080 } },
        { window: X, rect: { x: 0, y: 0, width: 900, height: 1080 } }
    ]);
    assert.equal(p.applied.left, 60);
    assert.deepEqual(p.reasons, [{ edge: "left", reason: "minFrame", windows: [X] }]);

    // LEFT against two stacked windows on the right: both cede equally.
    const wL = assignment(W, "Lhalf");
    const tr = assignment(X, "TR");
    const br = assignment(Y, "BR");
    const p2 = Logic.planResize([wL, tr, br], W, { right: 50 }, mf, a, 0);
    assert.equal(p2.type, "resize");
    assert.equal(p2.limited, false);
    assert.deepEqual(p2.rects.map((e) => [e.window.name, e.rect]), [
        ["W", { x: 0, y: 0, width: 1010, height: 1080 }],
        ["X", { x: 1010, y: 0, width: 910, height: 540 }],
        ["Y", { x: 1010, y: 540, width: 910, height: 540 }]
    ]);
    // Both neighbours hit minFrame 900 at the same time.
    const p3 = Logic.planResize([wL, tr, br], W, { right: 100 }, mf, a, 0);
    assert.equal(p3.applied.right, 60);
    assert.equal(p3.limited, true);
    assert.deepEqual(p3.reasons, [{ edge: "right", reason: "minFrame", windows: [X, Y] }]);
    assert.equal(p3.focusedRect.width, 1020);
    assert.deepEqual(p3.rects.slice(1).map((e) => e.rect.width), [900, 900]);
});

test("planResize keeps snapGap between windows and stops at the minimum separation", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const w = assignment(W, "Lhalf");
    const x = assignment(X, "Rhalf");
    // gap 8: window rects are inset 8 px, so adjacent windows are 16 px apart.
    assert.deepEqual(Logic.assignmentRect(w, a, 8), { x: 8, y: 8, width: 944, height: 1064 });
    assert.deepEqual(Logic.assignmentRect(x, a, 8), { x: 968, y: 8, width: 944, height: 1064 });
    const p = Logic.planResize([w, x], W, { right: 100 }, { width: 800, height: 100 }, a, 8);
    assert.equal(p.type, "resize");
    assert.equal(p.applied.right, 100);
    assert.deepEqual(p.rects[1].rect, { x: 1068, y: 8, width: 844, height: 1064 });
    // Separation stays exactly 2 * gap.
    assert.equal(p.rects[1].rect.x - (p.rects[0].rect.x + p.rects[0].rect.width), 16);

    // A non-touching window beyond a free gap caps the growth preserving gap.
    const customX = assignment(X, "Rhalf", { resized: true, rect: { x: 1100, y: 8, width: 100, height: 200 } });
    const pGap = Logic.planResize([w, customX], W, { right: 300 }, null, a, 8);
    assert.equal(pGap.applied.right, 132);
    assert.equal(pGap.limited, true);
    assert.deepEqual(pGap.reasons, [{ edge: "right", reason: "gap", windows: [X] }]);
    assert.equal(1100 - (pGap.rects[0].rect.x + pGap.rects[0].rect.width), 16);
});

test("planResize shrinks the focus when the delta is negative and stops at its minFrame", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const w = assignment(W, "Lhalf");
    const x = assignment(X, "Rhalf");
    const p = Logic.planResize([w, x], W, { right: -100 }, { width: 1, height: 1 }, a, 0);
    assert.equal(p.type, "resize");
    assert.equal(p.applied.right, -100);
    assert.deepEqual(p.rects, [
        { window: W, rect: { x: 0, y: 0, width: 860, height: 1080 } },
        { window: X, rect: { x: 860, y: 0, width: 1060, height: 1080 } }
    ]);
    // Focus minFrame is 900 wide: only -60 is possible.
    const p2 = Logic.planResize([assignment(W, "Lhalf"), assignment(X, "Rhalf")], W,
        { right: -200 }, { width: 900, height: 100 }, a, 0);
    assert.equal(p2.applied.right, -60);
    assert.equal(p2.limited, true);
    assert.deepEqual(p2.reasons, [{ edge: "right", reason: "minFrame", windows: [W] }]);
    assert.equal(p2.focusedRect.width, 900);
    assert.equal(p2.rects[1].rect.width, 1020);
});

test("planResize uses the 175x133 default minimum when minFrame is unavailable", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const p = Logic.planResize([assignment(W, "Lhalf"), assignment(X, "Rhalf")], W,
        { right: -1000 }, null, a, 0);
    assert.equal(p.type, "resize");
    assert.equal(p.applied.right, -(960 - 175));
    assert.equal(p.focusedRect.width, 175);
    assert.deepEqual(p.reasons, [{ edge: "right", reason: "minFrame", windows: [W] }]);

    const p2 = Logic.planResize([assignment(W, "Lhalf"), assignment(X, "Rhalf")], W,
        { right: 1000 }, () => null, a, 0);
    assert.equal(p2.applied.right, 960 - 175);
    assert.equal(p2.rects[1].rect.width, 175);
    assert.deepEqual(p2.reasons, [{ edge: "right", reason: "minFrame", windows: [X] }]);

    // Vertical default minimum is 133 px.
    const p3 = Logic.planResize([assignment(W, "TL"), assignment(X, "BL")], W,
        { down: -1000 }, null, a, 0);
    assert.equal(p3.focusedRect.height, 133);
    assert.deepEqual(p3.reasons, [{ edge: "down", reason: "minFrame", windows: [W] }]);
});

test("planResize supports corner drags (two axes) and ignores suspended or other-scope windows", () => {
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" }, Y = { name: "Y" };
    const p = Logic.planResize([
        assignment(W, "TL"), assignment(X, "TR"), assignment(Y, "BL")
    ], W, { right: 100, down: 100 }, null, a, 0);
    assert.equal(p.type, "resize");
    assert.equal(p.limited, false);
    assert.deepEqual(p.rects, [
        { window: W, rect: { x: 0, y: 0, width: 1060, height: 640 } },
        { window: X, rect: { x: 1060, y: 0, width: 860, height: 540 } },
        { window: Y, rect: { x: 0, y: 640, width: 960, height: 440 } }
    ]);

    // Suspended / minimized-reservation / other-screen windows do not constrain.
    const suspended = assignment(X, "Rhalf", { suspended: true });
    const reserved = assignment(Y, "Rhalf", { reservedMinimized: true });
    const other = assignment(Y, "Rhalf", { screenName: "HDMI-1" });
    const w = assignment(W, "Lhalf", { screenName: "eDP-1" });
    const px = Logic.planResize([w, suspended, reserved, other], W, { right: 100 }, null, a, 0);
    assert.equal(px.type, "resize");
    assert.equal(px.limited, false);
    assert.equal(px.focusedRect.width, 1060);
    assert.deepEqual(px.rects.map((e) => e.window), [W]);

    // Delta zero is a no-op; unassigned windows too.
    const zero = Logic.planResize([w], W, {}, null, a, 0);
    assert.equal(zero.type, "noop");
    assert.equal(zero.limited, false);
    const floating = Logic.planResize([w], X, { right: 50 }, null, a, 0);
    assert.equal(floating.type, "noop");
    assert.equal(floating.reason, "floating");
    // A fully blocked step reports limited with applied 0 and no rect changes.
    const blocked = Logic.planResize([assignment(W, "Lhalf"), assignment(X, "Rhalf")], W,
        { right: 50 }, { width: 960, height: 1 }, a, 0);
    assert.equal(blocked.type, "noop");
    assert.equal(blocked.limited, true);
    assert.equal(blocked.applied.right, 0);
    assert.deepEqual(blocked.rects, []);
    assert.deepEqual(blocked.reasons, [{ edge: "right", reason: "minFrame", windows: [X] }]);
});

test("mouseResizeEdges mirrors KWin gravity thirds/halves and mouseResizeDeltas maps signs", () => {
    const r = { x: 100, y: 50, width: 900, height: 600 };
    // Top band (y < 1/3): thirds horizontally.
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 200, y: 100 }), ["left", "up"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 500, y: 100 }), ["up"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 800, y: 100 }), ["right", "up"]);
    // Bottom band (y >= 2/3): thirds horizontally.
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 200, y: 600 }), ["left", "down"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 500, y: 600 }), ["down"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 800, y: 600 }), ["right", "down"]);
    // Middle band: halves horizontally.
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 300, y: 350 }), ["left"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 700, y: 350 }), ["right"]);
    // Boundaries: w/3 is not left, 2w/3 is right, w/2 in the middle band
    // is right, and h/3 is still the middle band.
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 400, y: 100 }), ["up"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 700, y: 100 }), ["right", "up"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 550, y: 350 }), ["right"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 400, y: 250 }), ["left"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 700, y: 450 }), ["right", "down"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 100, y: 50 }), ["left", "up"]);
    assert.deepEqual(Logic.mouseResizeEdges(r, { x: 999, y: 649 }), ["right", "down"]);
    assert.deepEqual(Logic.mouseResizeEdges(null, { x: 0, y: 0 }), []);
    assert.deepEqual(Logic.mouseResizeEdges({ x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 0 }), []);

    // Pointer deltas: moving right grows right or shrinks left.
    assert.deepEqual(Logic.mouseResizeDeltas(["right"], 40, 10), { left: 0, right: 40, up: 0, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas(["left"], 40, 10), { left: -40, right: 0, up: 0, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas(["left"], -40, 0), { left: 40, right: 0, up: 0, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas(["up"], 0, -30), { left: 0, right: 0, up: 30, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas(["down"], 0, 30), { left: 0, right: 0, up: 0, down: 30 });
    assert.deepEqual(Logic.mouseResizeDeltas(["right", "up"], 25, -15),
        { left: 0, right: 25, up: 15, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas([], 10, 10), { left: 0, right: 0, up: 0, down: 0 });
    assert.deepEqual(Logic.mouseResizeDeltas(null, 10, 10), { left: 0, right: 0, up: 0, down: 0 });

    // End-to-end: dragging the bottom-right quadrant right/down grows the
    // focus and shrinks only the neighbours that touch those edges.
    const a = area(0, 0, 1920, 1080);
    const W = { name: "W" }, X = { name: "X" };
    const list = [assignment(W, "Lhalf"), assignment(X, "TR")];
    const edges = Logic.mouseResizeEdges(Logic.assignmentRect(list[0], a, 0),
        { x: 800, y: 900 });
    assert.deepEqual(edges, ["right", "down"]);
    const deltas = Logic.mouseResizeDeltas(edges, 100, 50);
    const plan = Logic.planResize(list, W, deltas, null, a, 0);
    assert.equal(plan.type, "resize");
    assert.equal(plan.limited, true);
    assert.deepEqual(plan.reasons, [{ edge: "down", reason: "screen", windows: [] }]);
    assert.deepEqual(plan.rects.map((e) => [e.window.name, e.rect]), [
        ["W", { x: 0, y: 0, width: 1060, height: 1080 }],
        ["X", { x: 1060, y: 0, width: 860, height: 540 }]
    ]);
});

test("easeOutCubic clamps progress and follows the cubic curve", () => {
    assert.equal(Logic.easeOutCubic(0), 0);
    assert.equal(Logic.easeOutCubic(1), 1);
    assert.equal(Logic.easeOutCubic(-1), 0);
    assert.equal(Logic.easeOutCubic(2), 1);
    assert.equal(Logic.easeOutCubic(NaN), 0);
    assert.equal(Logic.easeOutCubic(0.5), 0.875);
    assert.ok(Math.abs(Logic.easeOutCubic(0.25) - 0.578125) < 1e-9);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
        const v = Logic.easeOutCubic(i / 20);
        assert.ok(v >= prev, "easing must be monotonic");
        prev = v;
    }
});

test("animationRect interpolates and returns the exact target at the end", () => {
    const from = { x: 0, y: 0, width: 960, height: 1080 };
    const to = { x: 960, y: 0, width: 960, height: 1080 };
    assert.deepEqual(Logic.animationRect(from, to, 0), from);
    assert.deepEqual(Logic.animationRect(from, to, 0.5),
        { x: 840, y: 0, width: 960, height: 1080 });
    assert.deepEqual(Logic.animationRect(from, to, 1), to);
    assert.deepEqual(Logic.animationRect(from, to, 2), to);
    assert.deepEqual(Logic.animationRect(from, to, -1), from);
    assert.deepEqual(Logic.animationRect(null, to, 0.5), to);
    assert.equal(Logic.animationRect(from, null, 0.5), null);

    // Target coordinates are copied verbatim once the animation completes.
    const exact = { x: 13, y: 27, width: 191, height: 73 };
    const end = Logic.animationRect(from, exact, 1);
    assert.deepEqual(end, exact);
    assert.notEqual(end, exact);
    // Intermediate frames stay whole-pixel and positive.
    for (let i = 0; i < 10; i++) {
        const r = Logic.animationRect(from, exact, i / 10);
        for (const k of ["x", "y", "width", "height"]) {
            assert.equal(Number.isInteger(r[k]), true);
        }
        assert.ok(r.width >= 1 && r.height >= 1);
    }
});

test("animationDuration scales 150 ms by KDE's factor, caps at 600 ms and honours the toggle", () => {
    assert.equal(Logic.BASE_ANIMATION_DURATION, 150);
    assert.equal(Logic.MAX_ANIMATION_DURATION, 600);
    assert.equal(Logic.animationDuration(true, 1), 150);
    assert.equal(Logic.animationDuration(true, 0.5), 75);
    assert.equal(Logic.animationDuration(true, 2), 300);
    assert.equal(Logic.animationDuration(true, 4), 600);
    assert.equal(Logic.animationDuration(true, 10), 600);
    assert.equal(Logic.animationDuration(true, "1.5"), 225);
    // Disabled checkbox or KDE factor 0 writes geometry immediately.
    assert.equal(Logic.animationDuration(false, 1), 0);
    assert.equal(Logic.animationDuration("false", 2), 0);
    assert.equal(Logic.animationDuration(true, 0), 0);
    assert.equal(Logic.animationDuration(true, "0"), 0);
    // Invalid factors fall back to the normal 150 ms duration.
    for (const invalid of [undefined, null, "", "abc", NaN, Infinity, -1]) {
        assert.equal(Logic.animationFactor(invalid), 1);
        assert.equal(Logic.animationDuration(true, invalid), 150);
    }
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

function floatingState(extra = {}) {
    return {
        normalWindow: true,
        pid: 1234,
        deleted: false,
        minimized: false,
        maximizeMode: 0,
        fullScreen: false,
        tiled: false,
        zoned: false,
        suspended: false,
        reservedMinimized: false,
        busy: false,
        ...extra
    };
}

test("appIdentity prefers desktopFileName and falls back to class/name", () => {
    assert.equal(Logic.appIdentity({ desktopFileName: " org.kde.dolphin ", resourceClass: "dolphin" }),
        "org.kde.dolphin");
    assert.equal(Logic.appIdentity({ desktopFileName: "", resourceClass: "konsole", resourceName: "konsole" }),
        "konsole");
    assert.equal(Logic.appIdentity({ desktopFileName: null, resourceClass: "  ", resourceName: "firefox" }),
        "firefox");
    assert.equal(Logic.appIdentity({ desktopFileName: "", resourceClass: "", resourceName: "" }), "");
    assert.equal(Logic.appIdentity(null), "");
    assert.equal(Logic.appIdentity({ desktopFileName: "a\nb", resourceClass: "dolphin" }), "dolphin");
});

test("remembered floating size only captures normal floating windows", () => {
    const key = "org.kde.dolphin";
    const rect = { x: 10, y: 20, width: 800.4, height: 600.6 };
    const empty = {};
    const first = Logic.rememberWindowSize(empty, key, rect, floatingState());
    assert.deepEqual(first, { "org.kde.dolphin": { width: 800, height: 601 } });
    assert.deepEqual(empty, {}, "update must not mutate the previous store");
    assert.deepEqual(Logic.rememberedSizeFor(first, key), { width: 800, height: 601 });
    assert.equal(Logic.rememberedSizeFor(first, "other"), null);

    // Same size returns the same reference (callers skip syncing).
    const again = Logic.rememberWindowSize(first, key, { width: 800, height: 601 }, floatingState());
    assert.equal(again, first);
    // Another app / different size updates immutably.
    const other = Logic.rememberWindowSize(first, "org.kde.konsole",
        { width: 900, height: 500 }, floatingState());
    assert.notEqual(other, first);
    assert.deepEqual(other[key], { width: 800, height: 601 });
    assert.deepEqual(other["org.kde.konsole"], { width: 900, height: 500 });

    // Every non-floating/unsafe state is ignored and keeps the previous value.
    const rejected = [
        floatingState({ deleted: true }),
        floatingState({ minimized: true }),
        floatingState({ maximizeMode: 3 }),
        floatingState({ fullScreen: true }),
        floatingState({ tiled: true }),
        floatingState({ zoned: true }),
        floatingState({ suspended: true }),
        floatingState({ reservedMinimized: true }),
        floatingState({ busy: true }),
        floatingState({ normalWindow: false }),
        floatingState({ pid: -1 })
    ];
    for (const state of rejected) {
        const unchanged = Logic.rememberWindowSize(first, key,
            { width: 1920, height: 1080 }, state);
        assert.equal(unchanged, first, JSON.stringify(state));
    }
    for (const invalid of [null, undefined, { width: 0, height: 100 },
        { width: -5, height: 10 }, { width: NaN, height: 10 }, { width: Infinity, height: 10 }]) {
        assert.equal(Logic.rememberWindowSize(first, key, invalid, floatingState()), first);
    }
    assert.equal(Logic.rememberWindowSize(first, "", rect, floatingState()), first);
    assert.equal(Logic.rememberWindowSize(first, "__proto__", rect, floatingState()), first);
});

test("remembered size persistence sanitizes malformed data and round-trips", () => {
    const store = {
        "org.kde.konsole": { width: 900, height: 500 },
        "org.kde.dolphin": { width: 800, height: 601 }
    };
    const serialized = Logic.serializeRememberedSizes(store);
    assert.equal(serialized, '{"org.kde.dolphin":{"width":800,"height":601},"org.kde.konsole":{"width":900,"height":500}}');
    assert.deepEqual(Logic.parseRememberedSizes(serialized), store);
    assert.deepEqual(Logic.parseRememberedSizes(""), {});
    assert.deepEqual(Logic.parseRememberedSizes("not json"), {});
    assert.deepEqual(Logic.parseRememberedSizes("[]"), {});
    assert.deepEqual(Logic.parseRememberedSizes('{"a":{"width":0,"height":5},"b":{"width":10,"height":20}}'),
        { b: { width: 10, height: 20 } });
    assert.deepEqual(Logic.parseRememberedSizes(
        '{"__proto__":{"width":10,"height":20},"constructor":{"width":10,"height":20},"x\\ny":{"width":10,"height":20}}'), {});
    assert.equal(Logic.serializeRememberedSizes({ bad: { width: 0, height: 1 } }), "{}");
});

test("rememberedWindowRect applies size only, clamps to area and minFrame", () => {
    const a = area(100, 50, 1000, 800);
    const size = { width: 600, height: 400 };
    // Keeps current position, changing only the size.
    assert.deepEqual(Logic.rememberedWindowRect(
        { x: 150, y: 180, width: 960, height: 800 }, size, a, null),
        { x: 150, y: 180, width: 600, height: 400 });
    // Clamps into the work area when keeping the top-left would overflow.
    assert.deepEqual(Logic.rememberedWindowRect(
        { x: 900, y: 700, width: 300, height: 200 }, size, a, null),
        { x: 500, y: 450, width: 600, height: 400 });
    // Respects minFrame; area fit wins when minFrame exceeds the area.
    assert.deepEqual(Logic.rememberedWindowRect({ x: 100, y: 50, width: 200, height: 200 },
        { width: 100, height: 100 }, a, { width: 300, height: 250 }),
        { x: 100, y: 50, width: 300, height: 250 });
    assert.deepEqual(Logic.rememberedWindowRect({ x: 100, y: 50, width: 200, height: 200 },
        { width: 5000, height: 5000 }, a, null),
        { x: 100, y: 50, width: 1000, height: 800 });
    // Without a current geometry, center inside the area.
    assert.deepEqual(Logic.rememberedWindowRect(null, { width: 400, height: 300 }, a, null),
        { x: 400, y: 300, width: 400, height: 300 });
    assert.equal(Logic.rememberedWindowRect(null, null, a, null), null);
    assert.equal(Logic.rememberedWindowRect(null, size, null, null), null);
    assert.equal(Logic.rememberedWindowRect(null, { width: 0, height: 1 }, a, null), null);
});

test("systemd helpers build safe Environment assignments and ExecStart references", () => {
    // Paths keep spaces, quotes and backslashes for QSettings to escape; only
    // '%' needs doubling for systemd specifier expansion.
    assert.equal(
        Logic.systemdEnvAssignment("TOOL", '/tmp/a b/50%/tool.sh'),
        "TOOL=/tmp/a b/50%%/tool.sh"
    );
    assert.equal(
        Logic.systemdEnvAssignment("TOOL", '/tmp/q"uote/back\\slash/tool.sh'),
        'TOOL=/tmp/q"uote/back\\slash/tool.sh'
    );
    assert.equal(
        Logic.systemdEnvAssignment("TOOL", "/tmp/line\nbreak"),
        null
    );
    assert.equal(Logic.systemdEnvAssignment("bad name", "/tmp/x"), null);
    assert.equal(Logic.systemdExecVarRef("TOOL"), "${TOOL}");
    assert.equal(Logic.systemdExecVarRef("bad-name"), null);
});
