.pragma library

// Pure logic for Dinamic Windows 11 Tiling.
//
// Everything in this file is free of KWin/QML objects: rectangles are plain
// {x, y, width, height} objects and zones are fractions of the screen work
// area. That keeps the geometry, the layout catalogue and the Snap Assist
// decisions unit-testable under plain Node (tests/logic.test.mjs).

// --------------------------------------------------------------------------
// Layout catalogue (Windows 11-style snap layouts).
//
// A zone is a fraction of the work area: {fx, fy, fw, fh}. Zones in every
// layout must tile the whole unit square without overlapping each other
// (tests/logic.test.mjs checks this). Card order is left to right.
// --------------------------------------------------------------------------

var LAYOUTS = [
    {
        id: "halves",
        zones: [
            { id: "left",  fx: 0,   fy: 0, fw: 0.5, fh: 1 },
            { id: "right", fx: 0.5, fy: 0, fw: 0.5, fh: 1 }
        ]
    },
    {
        id: "thirds",
        zones: [
            { id: "left",   fx: 0,     fy: 0, fw: 1 / 3, fh: 1 },
            { id: "center", fx: 1 / 3, fy: 0, fw: 1 / 3, fh: 1 },
            { id: "right",  fx: 2 / 3, fy: 0, fw: 1 / 3, fh: 1 }
        ]
    },
    {
        id: "leftWide",
        zones: [
            { id: "left",        fx: 0,     fy: 0,   fw: 2 / 3, fh: 1 },
            { id: "topRight",    fx: 2 / 3, fy: 0,   fw: 1 / 3, fh: 0.5 },
            { id: "bottomRight", fx: 2 / 3, fy: 0.5, fw: 1 / 3, fh: 0.5 }
        ]
    },
    {
        id: "rightWide",
        zones: [
            { id: "topLeft",    fx: 0,     fy: 0,   fw: 1 / 3, fh: 0.5 },
            { id: "bottomLeft", fx: 0,     fy: 0.5, fw: 1 / 3, fh: 0.5 },
            { id: "right",      fx: 1 / 3, fy: 0,   fw: 2 / 3, fh: 1 }
        ]
    },
    {
        id: "quarters",
        zones: [
            { id: "topLeft",     fx: 0,   fy: 0,   fw: 0.5, fh: 0.5 },
            { id: "topRight",    fx: 0.5, fy: 0,   fw: 0.5, fh: 0.5 },
            { id: "bottomLeft",  fx: 0,   fy: 0.5, fw: 0.5, fh: 0.5 },
            { id: "bottomRight", fx: 0.5, fy: 0.5, fw: 0.5, fh: 0.5 }
        ]
    },
    {
        id: "rows",
        zones: [
            { id: "top",    fx: 0, fy: 0,   fw: 1, fh: 0.5 },
            { id: "bottom", fx: 0, fy: 0.5, fw: 1, fh: 0.5 }
        ]
    },
    {
        id: "focus",
        zones: [
            { id: "left",   fx: 0,    fy: 0, fw: 0.25, fh: 1 },
            { id: "center", fx: 0.25, fy: 0, fw: 0.5,  fh: 1 },
            { id: "right",  fx: 0.75, fy: 0, fw: 0.25, fh: 1 }
        ]
    }
];

// Look up a layout by index (clamped) or its index by id (-1 when absent).
function layoutAt(index) {
    var i = Math.max(0, Math.min(LAYOUTS.length - 1, index | 0));
    return LAYOUTS[i];
}

function layoutIndexOf(id) {
    for (var i = 0; i < LAYOUTS.length; i++) {
        if (LAYOUTS[i].id === id) {
            return i;
        }
    }
    return -1;
}

// Look up a zone fraction by layout + zone id (null when absent).
function zoneOf(layoutIndex, zoneId) {
    var zones = layoutAt(layoutIndex).zones;
    for (var i = 0; i < zones.length; i++) {
        if (zones[i].id === zoneId) {
            return zones[i];
        }
    }
    return null;
}

// Index of a zone inside its layout, or -1 when absent.
function zoneIndexOf(layoutIndex, zoneId) {
    var zones = layoutAt(layoutIndex).zones;
    for (var i = 0; i < zones.length; i++) {
        if (zones[i].id === zoneId) {
            return i;
        }
    }
    return -1;
}

// --------------------------------------------------------------------------
// Geometry
// --------------------------------------------------------------------------

// Screen-space rect of a zone fraction inside `area`, inset by `gap` on
// every side (the margin between snapped windows and the screen edge).
// Edges are rounded once, then the gap is applied, so neighbouring zones
// stay pixel-aligned with each other for any screen size.
function zoneRect(area, zone, gap) {
    var g = gap || 0;
    var x1 = Math.round(area.x + area.width * zone.fx);
    var y1 = Math.round(area.y + area.height * zone.fy);
    var x2 = Math.round(area.x + area.width * (zone.fx + zone.fw));
    var y2 = Math.round(area.y + area.height * (zone.fy + zone.fh));
    return {
        x: x1 + g,
        y: y1 + g,
        width: Math.max(1, x2 - x1 - 2 * g),
        height: Math.max(1, y2 - y1 - 2 * g)
    };
}

// The same fraction inside a card rect (the mini diagram): no gap inset,
// the diagram touches the card edges like the Windows 11 cards do.
function zoneRectIn(originX, originY, width, height, zone) {
    return {
        x: originX + width * zone.fx,
        y: originY + height * zone.fy,
        width: width * zone.fw,
        height: height * zone.fh
    };
}

function rectRight(r) { return r.x + r.width; }
function rectBottom(r) { return r.y + r.height; }

// Area of the overlap between two rects (0 when disjoint).
function overlapArea(a, b) {
    var w = Math.min(rectRight(a), rectRight(b)) - Math.max(a.x, b.x);
    var h = Math.min(rectBottom(a), rectBottom(b)) - Math.max(a.y, b.y);
    if (w <= 0 || h <= 0) {
        return 0;
    }
    return w * h;
}

// Is (posX, posY) inside rect `r`, optionally grown by `margin` on every side?
function pointInRect(posX, posY, r, margin) {
    var m = margin || 0;
    return posX >= r.x - m && posX <= r.x + r.width + m
        && posY >= r.y - m && posY <= r.y + r.height + m;
}

// Both rects match within `tolerance` pixels on every side?
function rectsNearlyEqual(a, b, tolerance) {
    if (!a || !b) {
        return false;
    }
    var t = tolerance === undefined ? 1 : tolerance;
    return Math.abs(a.x - b.x) <= t
        && Math.abs(a.y - b.y) <= t
        && Math.abs(a.width - b.width) <= t
        && Math.abs(a.height - b.height) <= t;
}

// --------------------------------------------------------------------------
// Canonical slots (twelfths of the work area)
// --------------------------------------------------------------------------
//
// Every zone of every layout normalises to one of these 20 slots. A slot is
// (gx, gy, gw, gh) in twelfths; pixel geometry always comes from zoneRect,
// so gaps and pixel rounding stay identical for every trigger (picker,
// hover, drag band, Snap Assist).

var SLOTS = [
    { id: "Lhalf",        gx: 0, gy: 0,  gw: 6,  gh: 12 },
    { id: "Lthird",       gx: 0, gy: 0,  gw: 4,  gh: 12 },
    { id: "Cthird",       gx: 4, gy: 0,  gw: 4,  gh: 12 },
    { id: "Rthird",       gx: 8, gy: 0,  gw: 4,  gh: 12 },
    { id: "Lwide",        gx: 0, gy: 0,  gw: 8,  gh: 12 },
    { id: "RtopThird",    gx: 8, gy: 0,  gw: 4,  gh: 6 },
    { id: "RbottomThird", gx: 8, gy: 6,  gw: 4,  gh: 6 },
    { id: "Rwide",        gx: 4, gy: 0,  gw: 8,  gh: 12 },
    { id: "LtopThird",    gx: 0, gy: 0,  gw: 4,  gh: 6 },
    { id: "LbottomThird", gx: 0, gy: 6,  gw: 4,  gh: 6 },
    { id: "Rhalf",        gx: 6, gy: 0,  gw: 6,  gh: 12 },
    { id: "TL",           gx: 0, gy: 0,  gw: 6,  gh: 6 },
    { id: "TR",           gx: 6, gy: 0,  gw: 6,  gh: 6 },
    { id: "BL",           gx: 0, gy: 6,  gw: 6,  gh: 6 },
    { id: "BR",           gx: 6, gy: 6,  gw: 6,  gh: 6 },
    { id: "Top",          gx: 0, gy: 0,  gw: 12, gh: 6 },
    { id: "Bottom",       gx: 0, gy: 6,  gw: 12, gh: 6 },
    { id: "Lquarter",     gx: 0, gy: 0,  gw: 3,  gh: 12 },
    { id: "Cwide",        gx: 3, gy: 0,  gw: 6,  gh: 12 },
    { id: "Rquarter",     gx: 9, gy: 0,  gw: 3,  gh: 12 }
];

function slotKey(slot) {
    return slot ? slot.gx + "," + slot.gy + "," + slot.gw + "," + slot.gh : "";
}

function sameSlot(a, b) {
    return !!a && !!b && a.gx === b.gx && a.gy === b.gy
        && a.gw === b.gw && a.gh === b.gh;
}

// Canonical slot at exactly those twelfths, or null when it is not one of
// the 20 slots (the block swap refuses mappings outside the catalogue).
function slotAt(gx, gy, gw, gh) {
    for (var i = 0; i < SLOTS.length; i++) {
        var s = SLOTS[i];
        if (s.gx === gx && s.gy === gy && s.gw === gw && s.gh === gh) {
            return s;
        }
    }
    return null;
}

// Canonical slot of a layout zone, or null for unknown layouts/zones.
function slotOf(layoutIndex, zoneId) {
    var zone = zoneOf(layoutIndex, zoneId);
    if (!zone) {
        return null;
    }
    return slotAt(Math.round(zone.fx * 12), Math.round(zone.fy * 12),
        Math.round(zone.fw * 12), Math.round(zone.fh * 12));
}

// Screen-space rect of a canonical slot (same rounding and gap as zones).
function slotRect(slot, area, gap) {
    if (!slot) {
        return null;
    }
    return zoneRect(area, {
        fx: slot.gx / 12, fy: slot.gy / 12,
        fw: slot.gw / 12, fh: slot.gh / 12
    }, gap);
}

// Do two slots share positive area? Slots are grid aligned, so comparing
// their twelfths is exact.
function slotsOverlap(a, b) {
    if (!a || !b) {
        return false;
    }
    return a.gx < b.gx + b.gw && b.gx < a.gx + a.gw
        && a.gy < b.gy + b.gh && b.gy < a.gy + a.gh;
}

function slotContains(outer, inner) {
    return !!outer && !!inner
        && inner.gx >= outer.gx && inner.gy >= outer.gy
        && inner.gx + inner.gw <= outer.gx + outer.gw
        && inner.gy + inner.gh <= outer.gy + outer.gh;
}

function slotArea(slot) {
    return slot ? slot.gw * slot.gh : 0;
}

// --------------------------------------------------------------------------
// Cards grid
// --------------------------------------------------------------------------

// Columns/rows for `count` cards of `cardW` in an area `areaWidth` wide
// (2*chrome is frame + padding). As many single-row cards as fit; otherwise
// balanced rows (7 cards fitting 6 per row become 4 + 3, not 6 + 1).
function cardGrid(count, areaWidth, cardW, gap, chrome) {
    var n = Math.max(1, count);
    var maxCols = Math.max(1, Math.floor((areaWidth - chrome + gap) / (cardW + gap)));
    var rows = Math.ceil(n / maxCols);
    return { cols: Math.ceil(n / rows), rows: rows };
}

// Top-left offset of card `index` in the grid. A shorter last row is
// centred. Drawing and hit-testing both use this single source.
function cardOrigin(index, count, cols, cardW, cardH, gap) {
    var row = Math.floor(index / cols);
    var inRow = Math.min(cols, count - row * cols);
    return {
        x: (index % cols) * (cardW + gap) + (cols - inRow) * (cardW + gap) / 2,
        y: row * (cardH + gap)
    };
}

// --------------------------------------------------------------------------
// Drag trigger band
// --------------------------------------------------------------------------

// Horizontal span of the top trigger band: centred on the screen area,
// popup width plus `margin` on each side, clamped to the area. Drags toward
// the top corners stay outside the band and keep KWin's native corner
// tiling/maximizing behaviour.
function bandSpan(areaX, areaWidth, popupWidth, margin) {
    var centre = areaX + areaWidth / 2;
    var half = popupWidth / 2 + margin;
    return {
        left: Math.max(areaX, centre - half),
        right: Math.min(areaX + areaWidth, centre + half)
    };
}

// --------------------------------------------------------------------------
// Size awareness
// --------------------------------------------------------------------------

// Zone ids of `layoutIndex` too small for a window needing at least
// (minW x minH) frame pixels. Such zones are dimmed and never picked.
function unfitZones(layoutIndex, area, gap, minW, minH) {
    var out = [];
    var zones = layoutAt(layoutIndex).zones;
    for (var i = 0; i < zones.length; i++) {
        var r = zoneRect(area, zones[i], gap);
        if (r.width < minW || r.height < minH) {
            out.push(zones[i].id);
        }
    }
    return out;
}

// Next zone id in `layoutIndex` for keyboard cycling. `step` is +1/-1, an
// empty current zone starts at the first/last zone, and `skip` lists zone
// ids that cannot hold the window (they are skipped while others fit).
function cycleZone(layoutIndex, zoneId, step, skip) {
    var zones = layoutAt(layoutIndex).zones;
    var n = zones.length;
    var dir = step < 0 ? -1 : 1;
    var blocked = skip || [];
    var current = zoneId ? zoneIndexOf(layoutIndex, zoneId) : -1;
    var base = current < 0 ? (dir > 0 ? -1 : 0) : current;
    for (var k = 1; k <= n; k++) {
        var i = ((base + dir * k) % n + n) % n;
        if (blocked.indexOf(zones[i].id) < 0) {
            return zones[i].id;
        }
    }
    return zoneId && zoneIndexOf(layoutIndex, zoneId) >= 0 ? zoneId : zones[0].id;
}

// --------------------------------------------------------------------------
// Snap Assist decisions
// --------------------------------------------------------------------------

// Does any window rect in `rects` fill `zone`? A zone counts as occupied
// when a window covers at least `fraction` of it (default 0.85): snapped
// windows fill their zone exactly, so anything close is this zone's window.
function zoneOccupied(rects, zone, fraction) {
    var need = (fraction === undefined ? 0.85 : fraction) * zone.width * zone.height;
    for (var i = 0; i < rects.length; i++) {
        if (overlapArea(rects[i], zone) >= need) {
            return true;
        }
    }
    return false;
}

// The empty zones of a layout: [{id, rect}] for zones no window fills.
// `rects` are the frame rects of the windows on that screen and desktop.
function emptyZones(layoutIndex, area, gap, rects) {
    var out = [];
    var zones = layoutAt(layoutIndex).zones;
    for (var i = 0; i < zones.length; i++) {
        var r = zoneRect(area, zones[i], gap);
        if (!zoneOccupied(rects, r)) {
            out.push({ id: zones[i].id, rect: r });
        }
    }
    return out;
}

// Does a single window rect already occupy one of the layout's zones? Used
// to keep windows that are part of the layout out of the Snap Assist cards.
function occupiesAnyZone(layoutIndex, area, gap, rect, fraction) {
    var zones = layoutAt(layoutIndex).zones;
    for (var i = 0; i < zones.length; i++) {
        if (zoneOccupied([rect], zoneRect(area, zones[i], gap), fraction)) {
            return true;
        }
    }
    return false;
}

// A minimized assignment is a reservation: invisible to occupancy, swaps
// and fits, and displaced by any snap touching its slot (R8).
function isReservedMinimized(assignment) {
    return !!(assignment && assignment.reservedMinimized);
}

// Decision after the first snap of a window into a zone (sections 5.5, R18).
// `windows` lists user windows of the snapped window's desktop and monitor
// (including the snapped one unless flagged out); `settings` carries
// snapAssist, finderOnAlone, screenName and desktopId. Returns "finder",
// "gaps" or "none".
function postSnapDecision(snappedWindow, windows, emptyZones, settings, isFirstSnap) {
    if (!isFirstSnap) {
        return "none";
    }
    var s = settings || {};
    var list = windows || [];
    var count = 0;
    for (var i = 0; i < list.length; i++) {
        var w = list[i];
        if (!w || w.isUserWindow === false) {
            continue;
        }
        if (s.screenName !== undefined && w.screenName !== s.screenName) {
            continue;
        }
        if (s.desktopId !== undefined && !w.onAllDesktops && w.desktopId !== s.desktopId) {
            continue;
        }
        count++;
    }
    if (count === 0 && snappedWindow) {
        count = 1;
    }
    if (count <= 1) {
        return s.finderOnAlone === false ? "none" : "finder";
    }
    if (s.snapAssist === false) {
        return "none";
    }
    if (!emptyZones || emptyZones.length === 0) {
        return "none";
    }
    return "gaps";
}

// --------------------------------------------------------------------------
// Snap planning (R4, R8, R15)
// --------------------------------------------------------------------------
//
// An assignment is a plain record:
//   { window, slot, rect, resized, screenName, desktopId, area, restoreRect,
//     originLayout, originZone, reservedMinimized, suspended, lastSlot }
// `window` is an opaque value (the real KWin window in the UI, a plain tag
// in the tests).

function normalizeSlot(slot) {
    if (!slot) {
        return null;
    }
    if (typeof slot === "string") {
        var parts = slot.split(",");
        if (parts.length !== 4) {
            return null;
        }
        return slotAt(Number(parts[0]), Number(parts[1]), Number(parts[2]), Number(parts[3]));
    }
    return slotAt(slot.gx, slot.gy, slot.gw, slot.gh);
}

function assignmentOf(assignments, window) {
    var list = assignments || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].window === window) {
            return list[i];
        }
    }
    return null;
}

// Minimum frame for `window` in `slot`: accepts {width, height}, a function
// (window, slot) -> {width, height}, or null when no limit is known.
function minFrameOf(minFrame, window, slot) {
    if (!minFrame) {
        return null;
    }
    if (typeof minFrame === "function") {
        return minFrame(window, slot) || null;
    }
    return minFrame;
}

function fitsSlot(window, slot, minFrame, area, gap) {
    if (!area) {
        return true;
    }
    var r = slotRect(slot, area, gap);
    var mf = minFrameOf(minFrame, window, slot);
    if (!r || !mf) {
        return true;
    }
    return r.width >= mf.width && r.height >= mf.height;
}

// Does assignment `a` occupy (overlap) `target`? Resized assignments use
// their effective rect; canonical ones use their slot twelfths.
function assignmentOverlaps(a, target, area, gap) {
    if (!a || !a.slot) {
        return false;
    }
    if (a.resized && a.rect && area) {
        return overlapArea(a.rect, slotRect(target, area, gap)) > 0;
    }
    return slotsOverlap(a.slot, target);
}

// Relative projection of `inner` from slot `from` onto slot `to`, accepted
// only when the result is one of the 20 canonical slots (block swap).
function mapSlotInto(inner, from, to) {
    if (!inner || !from || !to) {
        return null;
    }
    var gx = to.gx + ((inner.gx - from.gx) / from.gw) * to.gw;
    var gy = to.gy + ((inner.gy - from.gy) / from.gh) * to.gh;
    var gw = (inner.gw / from.gw) * to.gw;
    var gh = (inner.gh / from.gh) * to.gh;
    var vals = [gx, gy, gw, gh];
    for (var i = 0; i < vals.length; i++) {
        if (Math.abs(vals[i] - Math.round(vals[i])) > 1e-9) {
            return null;
        }
    }
    return slotAt(Math.round(gx), Math.round(gy), Math.round(gw), Math.round(gh));
}

// 1-to-N block swap (section 6.4): the focused window takes the target slot
// and each visible occupant gets its relative position mapped into the
// focused window's previous canonical slot. Returns a plan or null when any
// condition fails (caller falls back to R4).
function planGroupSwap(assignments, focusedWindow, targetSlot, minFrame, area, gap) {
    var target = normalizeSlot(targetSlot);
    var mine = assignmentOf(assignments, focusedWindow);
    if (!target || !mine || mine.resized || mine.reservedMinimized || mine.suspended) {
        return null;
    }
    var list = assignments || [];
    var occupants = [];
    var i;
    for (i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a || a.window === focusedWindow || a.reservedMinimized || a.suspended) {
            continue;
        }
        if (slotsOverlap(a.slot, target)) {
            occupants.push(a);
        }
    }
    if (occupants.length < 2) {
        return null;
    }
    var areaSum = 0;
    for (i = 0; i < occupants.length; i++) {
        var o = occupants[i];
        if (o.resized || !slotContains(target, o.slot)) {
            return null;
        }
        for (var j = i + 1; j < occupants.length; j++) {
            if (slotsOverlap(o.slot, occupants[j].slot)) {
                return null;
            }
        }
        areaSum += slotArea(o.slot);
    }
    if (areaSum !== slotArea(target)) {
        return null;
    }
    if (!fitsSlot(focusedWindow, target, minFrame, area, gap)) {
        return null;
    }
    var moves = [{ window: focusedWindow, slot: target }];
    var seen = {};
    for (i = 0; i < occupants.length; i++) {
        var mapped = mapSlotInto(occupants[i].slot, target, mine.slot);
        if (!mapped || seen[slotKey(mapped)]) {
            return null;
        }
        if (!fitsSlot(occupants[i].window, mapped, minFrame, area, gap)) {
            return null;
        }
        seen[slotKey(mapped)] = true;
        moves.push({ window: occupants[i].window, slot: mapped });
    }
    return {
        type: "blockSwap",
        moves: moves,
        previousSlot: mine.slot,
        targetSlot: target
    };
}

// Resolve snapping `window` to `targetSlot` (R4): returns one of
//   { type: "reject", reason: "slot" | "minFrame" }
//   { type: "noop", assignment }
//   { type: "assign", moves: [{window, slot}], previous }
//   { type: "swap", moves: [{window, slot, rect?}], previous }
//   { type: "blockSwap", moves: [...], targetSlot }
//   { type: "evict", moves: [{window, slot}], evicted: [{window, assignment}], previous }
// Every result also carries `displacedReservations`: minimized assignments
// overlapping the target, removed without touching their windows (R8).
// `minFrame` accepts {width, height} or a function (window, slot). `area`
// and `gap` enable the minimum-size checks and the resized-rect handling;
// when omitted only the slot grid is used.
function planSnap(assignments, window, targetSlot, minFrame, area, gap) {
    var target = normalizeSlot(targetSlot);
    if (!target) {
        return { type: "reject", reason: "slot" };
    }
    var list = assignments || [];
    var mine = null;
    var occupants = [];
    var reservations = [];
    for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a) {
            continue;
        }
        if (a.window === window) {
            mine = a;
            continue;
        }
        if (!a.slot || a.suspended) {
            continue;
        }
        if (a.reservedMinimized) {
            if (assignmentOverlaps(a, target, area, gap)) {
                reservations.push(a);
            }
            continue;
        }
        if (assignmentOverlaps(a, target, area, gap)) {
            occupants.push(a);
        }
    }
    if (!fitsSlot(window, target, minFrame, area, gap)) {
        return { type: "reject", reason: "minFrame" };
    }
    if (mine && !mine.suspended && !mine.reservedMinimized && sameSlot(mine.slot, target)) {
        return { type: "noop", assignment: mine };
    }
    if (occupants.length === 0) {
        return {
            type: "assign",
            moves: [{ window: window, slot: target }],
            previous: mine,
            displacedReservations: reservations
        };
    }
    if (occupants.length === 1 && mine && !mine.reservedMinimized && !mine.suspended
            && fitsSlot(occupants[0].window, mine.slot, minFrame, area, gap)) {
        var x = occupants[0];
        var moveW = { window: window, slot: target };
        var moveX = { window: x.window, slot: mine.slot };
        if (mine.resized && mine.rect) {
            moveX.rect = mine.rect;
        }
        if (x.resized && x.rect) {
            moveW.rect = x.rect;
        }
        return {
            type: "swap",
            moves: [moveW, moveX],
            previous: mine,
            displacedReservations: reservations
        };
    }
    var block = planGroupSwap(assignments, window, target, minFrame, area, gap);
    if (block) {
        block.displacedReservations = reservations;
        return block;
    }
    return {
        type: "evict",
        moves: [{ window: window, slot: target }],
        evicted: occupants,
        previous: mine,
        displacedReservations: reservations
    };
}

// --------------------------------------------------------------------------
// Config coercion
// --------------------------------------------------------------------------

// Config number clamped to [lo, hi]; non-numeric input falls back.
function clampNumber(value, fallback, lo, hi) {
    var n = Number(value);
    if (value === undefined || value === null || value === "" || !isFinite(n)) {
        n = fallback;
    }
    return Math.min(Math.max(n, lo), hi);
}

// Config booleans may arrive as bool, int or "true"/"false" strings.
function boolValue(value, fallback) {
    if (value === undefined || value === null || value === "") {
        return fallback;
    }
    if (typeof value === "boolean") {
        return value;
    }
    var s = String(value).toLowerCase();
    if (s === "true" || s === "1" || s === "on" || s === "yes") {
        return true;
    }
    if (s === "false" || s === "0" || s === "off" || s === "no") {
        return false;
    }
    return fallback;
}
