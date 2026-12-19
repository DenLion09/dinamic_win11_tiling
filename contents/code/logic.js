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
