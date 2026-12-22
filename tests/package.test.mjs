// Regression checks for the KDE Store package builder (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageScript = path.join(repoRoot, "scripts", "package.mjs");

function parseZip(buffer) {
    const eocdOffset = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    assert.ok(eocdOffset >= 0, "missing ZIP end of central directory");
    const entryCount = buffer.readUInt16LE(eocdOffset + 10);
    let offset = buffer.readUInt32LE(eocdOffset + 16);
    const entries = new Map();
    for (let i = 0; i < entryCount; i++) {
        assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
        const method = buffer.readUInt16LE(offset + 10);
        const compressedSize = buffer.readUInt32LE(offset + 20);
        const nameLength = buffer.readUInt16LE(offset + 28);
        const extraLength = buffer.readUInt16LE(offset + 30);
        const commentLength = buffer.readUInt16LE(offset + 32);
        const externalAttrs = buffer.readUInt32LE(offset + 38);
        const localOffset = buffer.readUInt32LE(offset + 42);
        const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
        offset += 46 + nameLength + extraLength + commentLength;

        const localNameLength = buffer.readUInt16LE(localOffset + 26);
        const localExtraLength = buffer.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const raw = buffer.subarray(dataStart, dataStart + compressedSize);
        const data = method === 0 ? raw : zlib.inflateRawSync(raw);
        entries.set(name, {
            data,
            mode: (externalAttrs >>> 16) & 0o777,
        });
    }
    return entries;
}

function diskFiles(dir, relative = "") {
    const result = [];
    for (const name of fs.readdirSync(dir).sort()) {
        if (name.startsWith(".") || name.endsWith("~"))
            continue;
        const full = path.join(dir, name);
        const rel = relative ? `${relative}/${name}` : name;
        if (fs.statSync(full).isDirectory()) {
            result.push(...diskFiles(full, rel));
        } else {
            result.push(rel);
        }
    }
    return result;
}

test("package builds a self-contained .kwinscript for the KDE Store", (t) => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "dinamic-package-"));
    t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));

    const run = spawnSync(process.execPath, [packageScript, "--out-dir", outDir], {
        cwd: repoRoot,
        encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);

    const metadata = JSON.parse(
        fs.readFileSync(path.join(repoRoot, "metadata.json"), "utf8")
    );
    const fileName = `dinamic-win11-tiling-${metadata.KPlugin.Version}.kwinscript`;
    const archivePath = path.join(outDir, fileName);
    assert.ok(fs.existsSync(archivePath), "expected archive name from metadata version");

    const archive = fs.readFileSync(archivePath);
    const entries = parseZip(archive);

    const expectedNames = [
        "metadata.json",
        ...diskFiles(path.join(repoRoot, "contents"), "contents"),
    ].sort();
    assert.deepEqual([...entries.keys()].sort(), expectedNames);

    // Development-only files must never travel to the store package.
    for (const forbidden of ["scripts/install.sh", "tests/ui.test.mjs", "SRS.md",
        "README.md", "LICENSE", ".gitignore"]) {
        assert.ok(!entries.has(forbidden), `${forbidden} must not be packaged`);
    }

    assert.deepEqual(
        JSON.parse(entries.get("metadata.json").data.toString("utf8")),
        metadata
    );
    for (const tool of ["contents/tools/native-arrows.sh", "contents/tools/restore-watch.sh"]) {
        assert.equal(entries.get(tool).mode & 0o111, 0o111, `${tool} must stay executable`);
    }
    assert.equal(
        entries.get("contents/ui/main.qml").data.toString("utf8"),
        fs.readFileSync(path.join(repoRoot, "contents/ui/main.qml"), "utf8")
    );

    const sha256 = crypto.createHash("sha256").update(archive).digest("hex");
    assert.match(run.stdout, new RegExp(`SHA-256: ${sha256}`));
});

test("package rejects an invalid version before writing the archive", (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dinamic-package-bad-"));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const badRoot = path.join(tmp, "repo");
    fs.mkdirSync(path.join(badRoot, "scripts"), { recursive: true });
    fs.copyFileSync(packageScript, path.join(badRoot, "scripts", "package.mjs"));
    const metadata = JSON.parse(
        fs.readFileSync(path.join(repoRoot, "metadata.json"), "utf8")
    );
    metadata.KPlugin.Version = "1.0";
    fs.writeFileSync(path.join(badRoot, "metadata.json"), JSON.stringify(metadata));

    const run = spawnSync(process.execPath, [path.join(badRoot, "scripts", "package.mjs")], {
        cwd: badRoot,
        encoding: "utf8",
    });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /KPlugin\.Version debe ser semver/);
    assert.ok(!fs.existsSync(path.join(badRoot, "dist")));
});
