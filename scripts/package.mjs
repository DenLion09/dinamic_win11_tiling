#!/usr/bin/env node
// Build the KDE Store package for Dinamic Win11 Tiling.
//
// The archive is a .kwinscript (ZIP) with metadata.json and contents/ at the
// root, exactly what KPackage/KNewStuff expects for a KWin/Script package.
// Development-only files (scripts/, tests/, SRS.md, README.md, LICENSE, ...)
// are left out so the installed package is self-contained.
//
// Usage: node scripts/package.mjs [--out-dir DIR]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDirArgIndex = process.argv.indexOf("--out-dir");
const outDir = path.resolve(
    repoRoot,
    outDirArgIndex >= 0 && process.argv[outDirArgIndex + 1]
        ? process.argv[outDirArgIndex + 1]
        : "dist"
);

function fail(message) {
    console.error(`package: ${message}`);
    process.exit(1);
}

function readMetadata() {
    let metadata;
    try {
        metadata = JSON.parse(
            fs.readFileSync(path.join(repoRoot, "metadata.json"), "utf8")
        );
    } catch (error) {
        fail(`no se pudo leer metadata.json: ${error.message}`);
    }
    const plugin = metadata.KPlugin || {};
    if (metadata.KPackageStructure !== "KWin/Script")
        fail("metadata.json: KPackageStructure debe ser KWin/Script");
    if (plugin.Id !== "dinamic-win11-tiling")
        fail("metadata.json: KPlugin.Id debe ser dinamic-win11-tiling");
    if (typeof plugin.Version !== "string" || !/^\d+\.\d+\.\d+$/.test(plugin.Version))
        fail("metadata.json: KPlugin.Version debe ser semver (x.y.z)");
    if (!plugin.Name || !plugin.License)
        fail("metadata.json: faltan KPlugin.Name o KPlugin.License");
    return metadata;
}

function walk(dir, relative = "") {
    const entries = [];
    for (const name of fs.readdirSync(dir).sort()) {
        if (name.startsWith(".") || name.endsWith("~"))
            continue;
        const full = path.join(dir, name);
        const rel = relative ? `${relative}/${name}` : name;
        const stat = fs.statSync(full);
        if (stat.isDirectory()) {
            entries.push(...walk(full, rel));
        } else if (stat.isFile()) {
            entries.push({ full, name: rel, stat });
        }
    }
    return entries;
}

function dosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    const time = (date.getHours() << 11)
        | (date.getMinutes() << 5)
        | Math.floor(date.getSeconds() / 2);
    const day = ((year - 1980) << 9)
        | ((date.getMonth() + 1) << 5)
        | date.getDate();
    return { time, day };
}

function buildZip(files) {
    const chunks = [];
    const central = [];
    let offset = 0;
    const { time, day } = dosDateTime(new Date());

    for (const file of files) {
        const data = fs.readFileSync(file.full);
        const deflated = zlib.deflateRawSync(data, { level: 9 });
        const stored = deflated.length >= data.length;
        const payload = stored ? data : deflated;
        const method = stored ? 0 : 8;
        const crc = zlib.crc32(data);
        const name = Buffer.from(file.name, "utf8");
        const mode = file.stat.mode & 0o777;

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(day, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(payload.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);

        chunks.push(local, name, payload);

        const fileOffset = offset;
        offset += local.length + name.length + payload.length;

        const dir = Buffer.alloc(46);
        dir.writeUInt32LE(0x02014b50, 0);
        dir.writeUInt16LE((3 << 8) | 20, 4);
        dir.writeUInt16LE(20, 6);
        dir.writeUInt16LE(0x0800, 8);
        dir.writeUInt16LE(method, 10);
        dir.writeUInt16LE(time, 12);
        dir.writeUInt16LE(day, 14);
        dir.writeUInt32LE(crc, 16);
        dir.writeUInt32LE(payload.length, 20);
        dir.writeUInt32LE(data.length, 24);
        dir.writeUInt16LE(name.length, 28);
        dir.writeUInt16LE(0, 30);
        dir.writeUInt16LE(0, 32);
        dir.writeUInt16LE(0, 34);
        dir.writeUInt16LE(0, 36);
        dir.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38);
        dir.writeUInt32LE(fileOffset, 42);
        central.push(dir, name);
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const chunk of central) {
        centralSize += chunk.length;
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(centralOffset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...chunks, ...central, eocd]);
}

const metadata = readMetadata();
const version = metadata.KPlugin.Version;

const required = [
    "metadata.json",
    "contents/ui/main.qml",
    "contents/code/logic.js",
    "contents/config/main.xml",
    "contents/ui/config.ui",
    "contents/tools/native-arrows.sh",
    "contents/tools/restore-watch.sh",
];
const files = [
    {
        full: path.join(repoRoot, "metadata.json"),
        name: "metadata.json",
        stat: fs.statSync(path.join(repoRoot, "metadata.json")),
    },
    ...walk(path.join(repoRoot, "contents"), "contents"),
];
for (const requiredPath of required) {
    if (!files.some((file) => file.name === requiredPath))
        fail(`falta el archivo obligatorio del paquete: ${requiredPath}`);
}
for (const file of files) {
    if (file.name.startsWith("contents/tools/") && file.name.endsWith(".sh")
            && !(file.stat.mode & 0o111)) {
        fail(`${file.name} debe tener permiso de ejecución (chmod +x)`);
    }
}

const archive = buildZip(files);
const fileName = `dinamic-win11-tiling-${version}.kwinscript`;
const outputPath = path.join(outDir, fileName);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outputPath, archive);

const sha256 = crypto.createHash("sha256").update(archive).digest("hex");
console.log(`Paquete: ${path.relative(repoRoot, outputPath)} (${archive.length} bytes)`);
console.log(`Archivos: ${files.length}`);
console.log(`SHA-256: ${sha256}`);
