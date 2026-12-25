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

// Visual inset of `rect` by `padding` pixels on every side. Purely visual:
// callers keep snap/occupancy geometry on the original rect. Clamped so the
// result always keeps at least 1 px and stays centred in tiny rects.
function insetRect(rect, padding) {
    var p = Number(padding);
    var w = Math.max(1, rect.width);
    var h = Math.max(1, rect.height);
    if (!isFinite(p) || p <= 0) {
        return { x: rect.x, y: rect.y, width: w, height: h };
    }
    var ix = Math.min(Math.round(p), Math.floor((w - 1) / 2));
    var iy = Math.min(Math.round(p), Math.floor((h - 1) / 2));
    return {
        x: rect.x + ix,
        y: rect.y + iy,
        width: Math.max(1, w - 2 * ix),
        height: Math.max(1, h - 2 * iy)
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

// Default full-frame minimum used whenever the window provider is absent,
// returns null, or yields invalid dimensions. Keeping a conservative
// fallback makes fitsSlot/planSnap/planResize fail closed instead of
// accepting zones that are too small (SRS 6.2 / R4).
var MIN_FRAME = { width: 175, height: 133 };

function normalizeMinFrame(frame) {
    if (!frame || typeof frame !== "object") {
        return { width: MIN_FRAME.width, height: MIN_FRAME.height };
    }
    var width = Number(frame.width);
    var height = Number(frame.height);
    if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) {
        return { width: MIN_FRAME.width, height: MIN_FRAME.height };
    }
    return { width: width, height: height };
}

// Minimum frame for `window` in `slot`: accepts {width, height}, a function
// (window, slot) -> {width, height}, or null; missing/null/invalid results
// fall back to MIN_FRAME instead of disabling the check.
function minFrameOf(minFrame, window, slot) {
    var candidate = minFrame;
    if (typeof candidate === "function") {
        try {
            candidate = candidate(window, slot);
        } catch (e) {
            candidate = null;
        }
    }
    return normalizeMinFrame(candidate);
}

function fitsSlot(window, slot, minFrame, area, gap) {
    if (!area) {
        return true;
    }
    var r = slotRect(slot, area, gap);
    var mf = minFrameOf(minFrame, window, slot);
    if (!r) {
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
function planGroupSwap(assignments, focusedWindow, targetSlot, minFrame, area, gap, scope) {
    var target = normalizeSlot(targetSlot);
    var list = assignments || [];
    var mine = assignmentOf(list, focusedWindow);
    if (!target || !mine || mine.resized || mine.reservedMinimized || mine.suspended) {
        return null;
    }
    var activeScope = scope || mine;
    var occupants = [];
    var i;
    for (i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a || a.window === focusedWindow || a.reservedMinimized || a.suspended) {
            continue;
        }
        if (activeScope && !sameScope(a, activeScope)) {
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
// `minFrame` accepts {width, height} or a function (window, slot); when it
// is absent or yields null/invalid dimensions, MIN_FRAME (175x133) applies.
// `area` and `gap` enable the minimum-size checks and the resized-rect
// handling; when omitted only the slot grid is used.
function planSnap(assignments, window, targetSlot, minFrame, area, gap, scope) {
    var target = normalizeSlot(targetSlot);
    if (!target) {
        return { type: "reject", reason: "slot" };
    }
    var list = assignments || [];
    var mine = assignmentOf(list, window);
    var activeScope = scope || mine;
    var occupants = [];
    var reservations = [];
    for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a || a.window === window) {
            continue;
        }
        if (activeScope && !sameScope(a, activeScope)) {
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
    var block = planGroupSwap(assignments, window, target, minFrame, area, gap, activeScope);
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

// Decide what to do with a suspended assignment (maximized/fullscreen) when
// the window leaves that state (R7/R8). Returns:
//   { type: "none" }
//   { type: "detach", assignment, displacedReservations: [] }
//   { type: "reattach", assignment, slot, displacedReservations }
// Active occupants of another scope are ignored; overlapping minimized
// reservations in the same scope are displaced when `lastSlot` is reclaimed.
function planSuspendedRestore(assignments, window, area, gap) {
    var list = assignments || [];
    var a = assignmentOf(list, window);
    if (!a || !a.suspended) {
        return { type: "none" };
    }
    var slot = normalizeSlot(a.lastSlot);
    if (!slot) {
        return { type: "detach", assignment: a, displacedReservations: [] };
    }
    var blocked = false;
    var reservations = [];
    for (var i = 0; i < list.length; i++) {
        var x = list[i];
        if (!x || x === a || !x.slot) {
            continue;
        }
        if (!sameScope(x, a) || x.suspended) {
            continue;
        }
        if (x.reservedMinimized) {
            if (assignmentOverlaps(x, slot, area, gap)) {
                reservations.push(x);
            }
            continue;
        }
        if (assignmentOverlaps(x, slot, area, gap)) {
            blocked = true;
            break;
        }
    }
    if (blocked) {
        return { type: "detach", assignment: a, displacedReservations: [] };
    }
    return {
        type: "reattach",
        assignment: a,
        slot: slot,
        displacedReservations: reservations
    };
}

// --------------------------------------------------------------------------
// Resize planning (sections 6.5 / 6.6, R16 / R17)
// --------------------------------------------------------------------------

// Effective rect of an assignment: the custom rect when resized, otherwise
// the canonical slot rect.
function assignmentRect(assignment, area, gap) {
    if (!assignment) {
        return null;
    }
    if (assignment.resized && assignment.rect) {
        var r = assignment.rect;
        return { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    return slotRect(normalizeSlot(assignment.slot), area, gap);
}

function rectCopy(r) {
    return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
}

function rectsEqual(a, b) {
    return !!a && !!b && a.x === b.x && a.y === b.y
        && a.width === b.width && a.height === b.height;
}

function sameScope(a, b) {
    if (!a || !b) {
        return true;
    }
    if (a.screenName && b.screenName && a.screenName !== b.screenName) {
        return false;
    }
    if (a.desktopId !== null && a.desktopId !== undefined
            && b.desktopId !== null && b.desktopId !== undefined
            && String(a.desktopId) !== String(b.desktopId)) {
        return false;
    }
    return true;
}

function overlap1D(a0, aLen, b0, bLen) {
    return Math.min(a0 + aLen, b0 + bLen) - Math.max(a0, b0);
}

// Mouse-resize edges inferred from the gesture start point inside `rect`:
// mirrors KWin's MouseResize gravity (left/right bands at thirds on the top
// and bottom bands, halves in the middle band). Returns the subset of
// ["left", "right", "up", "down"] being dragged, combining two on corners.
function mouseResizeEdges(rect, pos) {
    if (!rect || !pos || !(rect.width > 0) || !(rect.height > 0)) {
        return [];
    }
    var x = pos.x - rect.x;
    var y = pos.y - rect.y;
    var w = rect.width;
    var h = rect.height;
    var left = x < w / 3;
    var right = x >= 2 * w / 3;
    var top = y < h / 3;
    var bottom = y >= 2 * h / 3;
    if (top) {
        if (left) {
            return ["left", "up"];
        }
        if (right) {
            return ["right", "up"];
        }
        return ["up"];
    }
    if (bottom) {
        if (left) {
            return ["left", "down"];
        }
        if (right) {
            return ["right", "down"];
        }
        return ["down"];
    }
    return x < w / 2 ? ["left"] : ["right"];
}

// Signed pointer delta -> planResize deltas for the dragged edges. Positive
// planResize deltas always mean the focus grows through that edge, so the
// left/up edges invert the pointer delta and right/down keep its sign.
function mouseResizeDeltas(edges, dx, dy) {
    var out = { left: 0, right: 0, up: 0, down: 0 };
    var list = edges || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i] === "left") {
            out.left = -dx;
        } else if (list[i] === "right") {
            out.right = dx;
        } else if (list[i] === "up") {
            out.up = -dy;
        } else if (list[i] === "down") {
            out.down = dy;
        }
    }
    return out;
}

// Plan a resize of `focusedWindow` and its adjacent windows (sections 6.5 /
// 6.6, R16 / R17). `deltas` is {left?, right?, up?, down?} in pixels, signed:
// positive values grow the focus through that edge, negative values shrink it
// (mouse drag); a corner combines two edges. Keyboard uses a single edge with
// the resizeStep delta; mouse reuses this with a snapshot of the rects taken
// at gesture start and deltas derived from the pointer.
//
// Returns:
//   {
//     type: "resize" | "noop",
//     rects: [{window, rect}],    // focus first, then changed neighbours
//     focusedRect: {x, y, width, height},
//     requested: {left, right, up, down},
//     applied: {left, right, up, down},
//     limited: bool,
//     reasons: [{edge: "left"|"right"|"up"|"down",
//                reason: "screen"|"minFrame"|"gap", windows: []}]
//   }
// Neighbours touching the moved edge cede the same distance on their side
// (the border stays straight); windows beyond a free gap cap the growth while
// preserving snapGap ("gap"); the screen edge caps it ("screen"); the focus or
// a neighbour reaching its minimum frame caps it ("minFrame"). `minFrame`
// accepts {width, height} or a function (window, slot); absent/null/invalid
// values fall back to MIN_FRAME (175x133).
function planResize(assignments, focusedWindow, deltas, minFrame, area, gap) {
    var g = gap || 0;
    var requested = { left: 0, right: 0, up: 0, down: 0 };
    var applied = { left: 0, right: 0, up: 0, down: 0 };
    var reasons = [];
    var result = {
        type: "noop",
        rects: [],
        focusedRect: null,
        requested: requested,
        applied: applied,
        limited: false,
        reasons: reasons
    };
    var list = assignments || [];
    var focus = assignmentOf(list, focusedWindow);
    if (!focusedWindow || !area || !focus || focus.suspended || focus.reservedMinimized) {
        result.reason = "floating";
        return result;
    }
    var focusRect = assignmentRect(focus, area, g);
    if (!focusRect) {
        result.reason = "slot";
        return result;
    }
    var originalFocus = rectCopy(focusRect);
    var src = deltas || {};
    requested.left = Number(src.left) || 0;
    requested.right = Number(src.right) || 0;
    requested.up = Number(src.up) || 0;
    requested.down = Number(src.down) || 0;

    var focusMin = minFrameOf(minFrame, focusedWindow, focus.slot);

    var others = [];
    var i;
    for (i = 0; i < list.length; i++) {
        var a = list[i];
        if (!a || a.window === focusedWindow || a.suspended || a.reservedMinimized || !a.slot) {
            continue;
        }
        if (!sameScope(a, focus)) {
            continue;
        }
        var r = assignmentRect(a, area, g);
        if (!r) {
            continue;
        }
        var mf = minFrameOf(minFrame, a.window, a.slot);
        others.push({
            window: a.window,
            rect: r,
            original: rectCopy(r),
            min: { width: mf.width, height: mf.height }
        });
    }

    function uniqueWindows(windows) {
        var out = [];
        for (var k = 0; k < windows.length; k++) {
            if (out.indexOf(windows[k]) < 0) {
                out.push(windows[k]);
            }
        }
        return out;
    }

    function processEdge(edge, dreq) {
        if (!dreq) {
            return;
        }
        var f = focusRect;
        var touching = [];
        var obstacles = [];
        var limits = [];
        var lo;
        var k;
        if (edge === "left" || edge === "right") {
            var edgeX = edge === "left" ? f.x : f.x + f.width;
            for (k = 0; k < others.length; k++) {
                var oh = others[k];
                var rh = oh.rect;
                if (overlap1D(f.y, f.height, rh.y, rh.height) <= 0) {
                    continue;
                }
                if (edge === "right") {
                    if (Math.abs(rh.x - (edgeX + 2 * g)) <= 1) {
                        touching.push(oh);
                        limits.push({ reason: "minFrame", limit: rh.width - oh.min.width, windows: [oh.window] });
                    } else if (rh.x > edgeX + 2 * g + 1) {
                        obstacles.push(oh);
                        limits.push({ reason: "gap", limit: rh.x - 2 * g - edgeX, windows: [oh.window] });
                    }
                } else {
                    var leftRight = rh.x + rh.width;
                    if (Math.abs((leftRight + 2 * g) - edgeX) <= 1) {
                        touching.push(oh);
                        limits.push({ reason: "minFrame", limit: rh.width - oh.min.width, windows: [oh.window] });
                    } else if (leftRight < edgeX - 2 * g - 1) {
                        obstacles.push(oh);
                        limits.push({ reason: "gap", limit: edgeX - leftRight - 2 * g, windows: [oh.window] });
                    }
                }
            }
            if (edge === "right") {
                limits.push({ reason: "screen", limit: (area.x + area.width - g) - edgeX, windows: [] });
                lo = focusMin.width - f.width;
            } else {
                limits.push({ reason: "screen", limit: edgeX - (area.x + g), windows: [] });
                lo = focusMin.width - f.width;
            }
        } else {
            var edgeY = edge === "up" ? f.y : f.y + f.height;
            for (k = 0; k < others.length; k++) {
                var ov = others[k];
                var rv = ov.rect;
                if (overlap1D(f.x, f.width, rv.x, rv.width) <= 0) {
                    continue;
                }
                if (edge === "up") {
                    var bottomV = rv.y + rv.height;
                    if (Math.abs((bottomV + 2 * g) - edgeY) <= 1) {
                        touching.push(ov);
                        limits.push({ reason: "minFrame", limit: rv.height - ov.min.height, windows: [ov.window] });
                    } else if (bottomV < edgeY - 2 * g - 1) {
                        obstacles.push(ov);
                        limits.push({ reason: "gap", limit: edgeY - bottomV - 2 * g, windows: [ov.window] });
                    }
                } else {
                    if (Math.abs(rv.y - (edgeY + 2 * g)) <= 1) {
                        touching.push(ov);
                        limits.push({ reason: "minFrame", limit: rv.height - ov.min.height, windows: [ov.window] });
                    } else if (rv.y > edgeY + 2 * g + 1) {
                        obstacles.push(ov);
                        limits.push({ reason: "gap", limit: rv.y - 2 * g - edgeY, windows: [ov.window] });
                    }
                }
            }
            limits.push({ reason: "screen", limit: edge === "up"
                ? edgeY - (area.y + g)
                : (area.y + area.height - g) - edgeY, windows: [] });
            lo = focusMin.height - f.height;
        }
        var hi = Infinity;
        for (k = 0; k < limits.length; k++) {
            if (limits[k].limit < hi) {
                hi = limits[k].limit;
            }
        }
        var d = Math.min(Math.max(dreq, lo), hi);
        if (Math.abs(d - dreq) > 1e-9) {
            if (dreq > hi + 1e-9) {
                var kinds = ["minFrame", "gap", "screen"];
                for (var ki = 0; ki < kinds.length; ki++) {
                    var kind = kinds[ki];
                    var hit = false;
                    var wins = [];
                    for (k = 0; k < limits.length; k++) {
                        if (limits[k].reason === kind && Math.abs(limits[k].limit - hi) <= 1e-9) {
                            hit = true;
                            wins = wins.concat(limits[k].windows);
                        }
                    }
                    if (hit) {
                        reasons.push({ edge: edge, reason: kind, windows: uniqueWindows(wins) });
                        break;
                    }
                }
            } else if (dreq < lo - 1e-9) {
                reasons.push({ edge: edge, reason: "minFrame", windows: [focusedWindow] });
            }
        }
        applied[edge] = d;
        if (edge === "right") {
            f.width += d;
            for (k = 0; k < touching.length; k++) {
                touching[k].rect.x += d;
                touching[k].rect.width -= d;
            }
        } else if (edge === "left") {
            f.x -= d;
            f.width += d;
            for (k = 0; k < touching.length; k++) {
                touching[k].rect.width -= d;
            }
        } else if (edge === "down") {
            f.height += d;
            for (k = 0; k < touching.length; k++) {
                touching[k].rect.y += d;
                touching[k].rect.height -= d;
            }
        } else {
            f.y -= d;
            f.height += d;
            for (k = 0; k < touching.length; k++) {
                touching[k].rect.height -= d;
            }
        }
    }

    processEdge("left", requested.left);
    processEdge("right", requested.right);
    processEdge("up", requested.up);
    processEdge("down", requested.down);

    var changed = false;
    if (!rectsEqual(focusRect, originalFocus)) {
        result.rects.push({ window: focusedWindow, rect: rectCopy(focusRect) });
        changed = true;
    }
    for (i = 0; i < others.length; i++) {
        var o = others[i];
        if (!rectsEqual(o.rect, o.original)) {
            result.rects.push({ window: o.window, rect: rectCopy(o.rect) });
            changed = true;
        }
    }
    result.type = changed ? "resize" : "noop";
    result.focusedRect = rectCopy(focusRect);
    result.limited = reasons.length > 0;
    return result;
}

// --------------------------------------------------------------------------
// Window transitions (section 6.1 / 6.4, R15)
// --------------------------------------------------------------------------
//
// Directional graph for Super+arrow. Keys are the basic window states; the
// values are the target slot id, an "@ACTION" marker (maximize / minimize /
// unsnap) or null for a no-op. The graph is symmetric between adjacent
// quadrants/halves so TR <-> BR and every other pair follow the same rule:
// an occupied slot destination is resolved by planSnap's default swap.

var STATE_BY_SLOT_ID = {
    Lhalf: "LEFT",
    Rhalf: "RIGHT",
    Top: "TOP",
    Bottom: "BOTTOM",
    TL: "TL", TR: "TR", BL: "BL", BR: "BR"
};

var TRANSITIONS = {
    FLOATING:  { left: "Lhalf", right: "Rhalf", up: "@MAXIMIZED", down: "@MINIMIZED" },
    MAXIMIZED: { left: "Lhalf", right: "Rhalf", up: "Top",       down: "@FLOATING" },
    LEFT:      { left: null,    right: "Rhalf", up: "TL",        down: "BL" },
    RIGHT:     { left: "Lhalf", right: null,    up: "TR",        down: "BR" },
    TOP:       { left: "TL",    right: "TR",    up: "@MAXIMIZED", down: "Bottom" },
    BOTTOM:    { left: "BL",    right: "BR",    up: "Top",       down: "@FLOATING" },
    TL:        { left: "Lhalf", right: "TR",    up: "Top",       down: "BL" },
    TR:        { left: "TL",    right: "Rhalf", up: "Top",       down: "BR" },
    BL:        { left: "Lhalf", right: "BR",    up: "TL",        down: "Bottom" },
    BR:        { left: "BL",    right: "Rhalf", up: "TR",        down: "Bottom" },
    CUSTOM:    { left: null,    right: null,    up: "@MAXIMIZED", down: "@FLOATING" }
};

var DIRECTION_ALIASES = {
    left: "left", right: "right", up: "up", top: "up", down: "down", bottom: "down"
};

function normalizeDirection(direction) {
    return DIRECTION_ALIASES[String(direction || "").toLowerCase()] || null;
}

function slotById(id) {
    for (var i = 0; i < SLOTS.length; i++) {
        if (SLOTS[i].id === id) {
            return SLOTS[i];
        }
    }
    return null;
}

// Basic FSM state of a canonical slot, or null for the 12 non-basic slots
// (accessible only through the action bar, section 6.2).
function slotState(slot) {
    var s = normalizeSlot(slot);
    return s ? (STATE_BY_SLOT_ID[s.id] || null) : null;
}

// First layout/zone that normalises to `slot`; lets the UI reuse applySnap.
function layoutZoneForSlot(slot) {
    var target = normalizeSlot(slot);
    if (!target) {
        return null;
    }
    for (var li = 0; li < LAYOUTS.length; li++) {
        var zones = LAYOUTS[li].zones;
        for (var zi = 0; zi < zones.length; zi++) {
            var s = slotOf(li, zones[zi].id);
            if (s && sameSlot(s, target)) {
                return { layout: li, zone: zones[zi].id };
            }
        }
    }
    return null;
}

// Plan a Super+arrow transition (sections 6.1 / 6.4, R15). `state` is the
// focused window's state ("FLOATING", "MAXIMIZED", a basic zone state,
// "CUSTOM" for a non-basic slot, or null/undefined to derive it from its
// assignment). Returns:
//   { type: "maximize" | "minimize" | "unsnap", window, from }
//   { type: "noop", reason: "direction" | "minimized" | "state" | "noTransition" }
//   or the result of planSnap (reject/noop/assign/swap/blockSwap/evict) with
//   `from` and `targetSlot` attached when the transition targets a slot.
// The occupied destination follows planSnap's default swap / block swap /
// R4 fallback: no extra modifier is ever needed.
function planTransition(assignments, focusedWindow, direction, state, minFrame, area, gap, scope) {
    var dir = normalizeDirection(direction);
    if (!dir) {
        return { type: "noop", reason: "direction" };
    }
    var list = assignments || [];
    var mine = assignmentOf(list, focusedWindow);
    var current = state;
    if (current === undefined || current === null || current === "") {
        if (!mine) {
            current = "FLOATING";
        } else if (mine.reservedMinimized) {
            return { type: "noop", reason: "minimized" };
        } else if (mine.suspended) {
            current = "MAXIMIZED";
        } else {
            current = slotState(mine.slot) || "CUSTOM";
        }
    }
    var row = TRANSITIONS[current];
    if (!row) {
        var derived = slotState(current);
        if (!derived) {
            return { type: "noop", reason: "state" };
        }
        current = derived;
        row = TRANSITIONS[current];
    }
    if (current === "FLOATING" && mine && !mine.suspended && !mine.reservedMinimized) {
        // The caller said FLOATING but the window has a live assignment.
        current = slotState(mine.slot) || "CUSTOM";
        row = TRANSITIONS[current];
    }
    if (current === "MAXIMIZED" && mine && !mine.suspended && !mine.reservedMinimized) {
        // A non-suspended assignment means the window is really zoned.
        current = slotState(mine.slot) || "CUSTOM";
        row = TRANSITIONS[current];
    }
    var target = row[dir];
    if (!target) {
        return { type: "noop", reason: "noTransition", from: current };
    }
    if (target === "@MAXIMIZED") {
        return { type: "maximize", window: focusedWindow, from: current };
    }
    if (target === "@MINIMIZED") {
        return { type: "minimize", window: focusedWindow, from: current };
    }
    if (target === "@FLOATING") {
        return { type: "unsnap", window: focusedWindow, from: current };
    }
    var targetSlot = slotById(target);
    if (!targetSlot) {
        return { type: "noop", reason: "state", from: current };
    }
    var plan = planSnap(list, focusedWindow, targetSlot, minFrame, area, gap, scope || mine);
    plan.from = current;
    plan.targetSlot = targetSlot;
    return plan;
}

// --------------------------------------------------------------------------
// Geometry transitions (section 6.7)
// --------------------------------------------------------------------------

// --------------------------------------------------------------------------
// Easing and animation timing
// --------------------------------------------------------------------------

// Base geometry transition duration (ms) and cap when scaled by KDE's global
// AnimationDurationFactor (kwinrc [KDE], default 1.0).
var BASE_ANIMATION_DURATION = 150;
var MAX_ANIMATION_DURATION = 600;

// KDE global animation factor sanitized: invalid/negative values fall back to
// 1.0 and 0 is preserved (animations disabled).
function animationFactor(factor) {
    var n = Number(factor);
    if (factor === undefined || factor === null || factor === "" || !isFinite(n) || n < 0) {
        return 1;
    }
    return n;
}

// Effective animation duration in ms for the window transitions and the
// selector slide. Returns 0 when animations are disabled or KDE's factor is 0,
// and caps the scaled duration at MAX_ANIMATION_DURATION.
function animationDuration(enabled, factor) {
    if (!boolValue(enabled, true)) {
        return 0;
    }
    var f = animationFactor(factor);
    if (f === 0) {
        return 0;
    }
    var duration = Math.round(BASE_ANIMATION_DURATION * f);
    return Math.min(MAX_ANIMATION_DURATION, Math.max(0, duration));
}

// Ease-out cubic with progress clamped to [0, 1].
function easeOutCubic(t) {
    var p = Number(t);
    if (!isFinite(p)) p = 0;
    p = Math.min(Math.max(p, 0), 1);
    var inv = 1 - p;
    return 1 - inv * inv * inv;
}

// Interpolated frame between `from` and `to` for a progress in [0, 1].
// Intermediate frames are rounded to whole pixels; at >= 1 the exact target
// rect is returned so the final write matches planSnap/planResize.
function animationRect(from, to, progress) {
    if (!to) return null;
    var p = Number(progress);
    if (!isFinite(p)) p = 0;
    var src = from || to;
    if (p >= 1) {
        return { x: to.x, y: to.y, width: to.width, height: to.height };
    }
    var e = easeOutCubic(p);
    return {
        x: Math.round(src.x + (to.x - src.x) * e),
        y: Math.round(src.y + (to.y - src.y) * e),
        width: Math.max(1, Math.round(src.width + (to.width - src.width) * e)),
        height: Math.max(1, Math.round(src.height + (to.height - src.height) * e))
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

// --------------------------------------------------------------------------
// Remembered floating size (R5/R6/R7, section 6.3)
// --------------------------------------------------------------------------
//
// KWin itself does not persist window geometry across close/reopen; apps save
// their own window size on close (e.g. KWindowConfig's per-screen state).
// Since KWin scripts have no pre-close hook, the script keeps the last valid
// floating size per application and reapplies it when a new window opens.

function rememberedKeyValid(key) {
    if (typeof key !== "string") {
        return false;
    }
    var text = key.trim();
    if (!text || text.length > 512) {
        return false;
    }
    if (text === "__proto__" || text === "constructor" || text === "prototype") {
        return false;
    }
    return !/[\u0000-\u001f\u007f]/.test(text);
}

// Stable per-application identity exposed by KWin windows. Prefer the desktop
// file name (org.kde.dolphin), falling back to WM_CLASS-like properties.
function appIdentity(info) {
    if (!info) {
        return "";
    }
    var candidates = [info.desktopFileName, info.resourceClass, info.resourceName];
    for (var i = 0; i < candidates.length; i++) {
        var candidate = candidates[i];
        if (typeof candidate !== "string") {
            continue;
        }
        var text = candidate.trim();
        if (text && rememberedKeyValid(text)) {
            return text;
        }
    }
    return "";
}

function validRememberedSize(rect) {
    if (!rect || typeof rect !== "object") {
        return false;
    }
    var width = Number(rect.width);
    var height = Number(rect.height);
    return isFinite(width) && isFinite(height) && width >= 1 && height >= 1;
}

// Only a normal floating window has a user-meaningful remembered size.
// Zoned/tiled geometry, maximized/fullscreen, suspended assignments,
// minimized reservations and script-driven geometry writes are not captured.
function isRememberableWindowState(state) {
    if (!state) {
        return false;
    }
    if (state.deleted || state.minimized) {
        return false;
    }
    if (state.pid === -1) {
        return false;
    }
    if (state.normalWindow === false) {
        return false;
    }
    if (state.maximizeMode) {
        return false;
    }
    if (state.fullScreen || state.tiled) {
        return false;
    }
    if (state.zoned || state.suspended || state.reservedMinimized) {
        return false;
    }
    return !state.busy;
}

function rememberedSizeFor(store, key) {
    if (!store || typeof store !== "object" || !rememberedKeyValid(key)) {
        return null;
    }
    if (!Object.prototype.hasOwnProperty.call(store, key)) {
        return null;
    }
    var entry = store[key];
    if (!validRememberedSize(entry)) {
        return null;
    }
    return { width: Math.round(Number(entry.width)), height: Math.round(Number(entry.height)) };
}

// Pure update: returns the same store reference when nothing changes (invalid
// state/geometry or identical size) so callers can skip persisting.
function rememberWindowSize(store, key, rect, state) {
    var current = (store && typeof store === "object") ? store : {};
    if (!rememberedKeyValid(key) || !isRememberableWindowState(state)
            || !validRememberedSize(rect)) {
        return current;
    }
    var width = Math.round(Number(rect.width));
    var height = Math.round(Number(rect.height));
    var previous = Object.prototype.hasOwnProperty.call(current, key) ? current[key] : null;
    if (validRememberedSize(previous)
            && Math.round(Number(previous.width)) === width
            && Math.round(Number(previous.height)) === height) {
        return current;
    }
    var next = {};
    for (var name in current) {
        if (Object.prototype.hasOwnProperty.call(current, name)) {
            next[name] = current[name];
        }
    }
    next[key] = { width: width, height: height };
    return next;
}

function serializeRememberedSizes(store) {
    var source = (store && typeof store === "object") ? store : {};
    var keys = [];
    for (var name in source) {
        if (Object.prototype.hasOwnProperty.call(source, name) && rememberedKeyValid(name)) {
            keys.push(name);
        }
    }
    keys.sort();
    var out = {};
    for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (validRememberedSize(source[key])) {
            out[key] = {
                width: Math.round(Number(source[key].width)),
                height: Math.round(Number(source[key].height))
            };
        }
    }
    return JSON.stringify(out);
}

function parseRememberedSizes(text) {
    var raw;
    try {
        raw = JSON.parse(String(text === undefined || text === null ? "" : text));
    } catch (e) {
        return {};
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
    }
    var out = {};
    for (var key in raw) {
        if (!Object.prototype.hasOwnProperty.call(raw, key)) {
            continue;
        }
        if (!rememberedKeyValid(key) || !validRememberedSize(raw[key])) {
            continue;
        }
        out[key] = {
            width: Math.round(Number(raw[key].width)),
            height: Math.round(Number(raw[key].height))
        };
    }
    return out;
}

// Size-only rewrite for a freshly opened window: keep its current top-left
// (placement by KWin) and clamp the remembered size into the current work
// area, respecting minFrame.
function rememberedWindowRect(current, remembered, area, minFrame) {
    if (!remembered || !area || !validRememberedSize(remembered)) {
        return null;
    }
    var areaWidth = Number(area.width);
    var areaHeight = Number(area.height);
    if (!isFinite(area.width) || !isFinite(area.height) || areaWidth <= 0 || areaHeight <= 0) {
        return null;
    }
    var mf = normalizeMinFrame(minFrame);
    var width = Math.min(areaWidth, Math.max(mf.width, Math.round(Number(remembered.width))));
    var height = Math.min(areaHeight, Math.max(mf.height, Math.round(Number(remembered.height))));
    var x = (current && isFinite(Number(current.x)))
        ? Math.round(Number(current.x))
        : Math.round(Number(area.x) + (areaWidth - width) / 2);
    var y = (current && isFinite(Number(current.y)))
        ? Math.round(Number(current.y))
        : Math.round(Number(area.y) + (areaHeight - height) / 2);
    x = Math.max(Number(area.x), Math.min(x, Number(area.x) + areaWidth - width));
    y = Math.max(Number(area.y), Math.min(y, Number(area.y) + areaHeight - height));
    return { x: x, y: y, width: width, height: height };
}

// --------------------------------------------------------------------------
// systemd unit escaping (section 9.3)
// --------------------------------------------------------------------------

function hasUnitControlChars(text) {
    return /[\u0000-\u001f\u007f]/.test(text);
}

// Build a systemd Environment= assignment whose value survives both the
// QSettings INI escaping used by QtCore.Settings and systemd's own unquoting
// and specifier expansion. Control characters are rejected (returns null).
// Backslashes and quotes are escaped by QSettings on write and unescaped once
// by systemd; '%' must be doubled here because systemd expands specifiers.
function systemdEnvAssignment(name, value) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
    var text = String(value);
    if (hasUnitControlChars(text)) return null;
    return name + "=" + text.replace(/%/g, "%%");
}

// Reference an environment variable as a single ExecStart argument
// (${NAME} is not word-split by systemd, unlike $NAME).
function systemdExecVarRef(name) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
    return "${" + name + "}";
}
