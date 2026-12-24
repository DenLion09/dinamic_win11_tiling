// Regression checks for the decoupled install/uninstall flow and the packaged
// KDE Store helpers (run with `mise run test`).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fakeTool = path.join(repoRoot, "tests", "fixtures", "fake-tool.mjs");

const installSh = fs.readFileSync(path.join(repoRoot, "scripts/install.sh"), "utf8");
const uninstallSh = fs.readFileSync(path.join(repoRoot, "scripts/uninstall.sh"), "utf8");
const nativeArrowsSh = fs.readFileSync(
    path.join(repoRoot, "contents/tools/native-arrows.sh"),
    "utf8"
);
const restoreWatchSh = fs.readFileSync(
    path.join(repoRoot, "contents/tools/restore-watch.sh"),
    "utf8"
);

const NATIVE_NAMES = [
    "Window Quick Tile Left",
    "Window Quick Tile Right",
    "Window Quick Tile Top",
    "Window Quick Tile Bottom",
    "Window to Previous Screen",
    "Window to Next Screen",
];

const DEFAULT_NATIVE_KEYS = {
    "Window Quick Tile Left": [[285212690, 0, 0, 0]],
    "Window Quick Tile Right": [[285212692, 0, 0, 0]],
    "Window Quick Tile Top": [[285212691, 0, 0, 0]],
    "Window Quick Tile Bottom": [[285212693, 0, 0, 0]],
    "Window to Previous Screen": [[318767122, 0, 0, 0]],
    "Window to Next Screen": [[318767124, 0, 0, 0]],
};

function makeEnvironment(t, extraEnv = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dinamic-store-test-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const home = path.join(root, "home");
    const xdgConfig = path.join(home, ".config");
    const xdgData = path.join(home, ".local", "share");
    const xdgState = path.join(home, ".local", "state");
    const xdgRuntime = path.join(root, "run");
    const bin = path.join(root, "bin");
    const fakeState = path.join(root, "fake-state");
    for (const dir of [home, xdgConfig, xdgData, xdgState, xdgRuntime, bin, fakeState]) {
        fs.mkdirSync(dir, { recursive: true });
    }
    for (const tool of ["gdbus", "kwriteconfig6", "kreadconfig6", "systemctl"]) {
        const wrapper = path.join(bin, tool);
        fs.writeFileSync(wrapper,
            `#!/bin/sh\nFAKE_TOOL=${tool} exec "${process.execPath}" "${fakeTool}" "$@"\n`);
        fs.chmodSync(wrapper, 0o755);
    }
    const env = {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: xdgConfig,
        XDG_DATA_HOME: xdgData,
        XDG_STATE_HOME: xdgState,
        XDG_RUNTIME_DIR: xdgRuntime,
        PATH: `${bin}:${process.env.PATH}`,
        FAKE_STATE_DIR: fakeState,
        DINAMIC_RESTORE_SETTLE: "0",
        ...extraEnv,
    };
    return { root, home, xdgConfig, xdgData, xdgState, xdgRuntime, bin, fakeState, env };
}

function copyPackage(e) {
    const dest = path.join(e.xdgData, "kwin", "scripts", "dinamic-win11-tiling");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(path.join(repoRoot, "contents"), path.join(dest, "contents"), {
        recursive: true,
    });
    fs.copyFileSync(
        path.join(repoRoot, "metadata.json"),
        path.join(dest, "metadata.json")
    );
    return dest;
}

function runRaw(e, script, args = [], extraEnv = {}) {
    return spawnSync("bash", [script, ...args], {
        env: { ...e.env, ...extraEnv },
        encoding: "utf8",
    });
}

function run(e, script, args = [], extraEnv = {}) {
    const result = runRaw(e, script, args, extraEnv);
    assert.equal(
        result.status,
        0,
        `${path.basename(script)} ${args.join(" ")} failed:\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`
    );
    return result;
}

function readCalls(e) {
    const file = path.join(e.fakeState, "calls.log");
    if (!fs.existsSync(file)) {
        return [];
    }
    return fs.readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
}

function readKGlobalAccel(e) {
    return JSON.parse(
        fs.readFileSync(path.join(e.fakeState, "kglobalaccel.json"), "utf8")
    );
}

function readKWinState(e) {
    const file = path.join(e.fakeState, "kwin.json");
    if (!fs.existsSync(file)) {
        return { loaded: true };
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeKwinrc(e, enabled) {
    const kwinrc = path.join(e.xdgConfig, "kwinrc");
    fs.mkdirSync(path.dirname(kwinrc), { recursive: true });
    fs.writeFileSync(
        kwinrc,
        `[Plugins]\ndinamic-win11-tilingEnabled=${enabled ? "true" : "false"}\n`
    );
    return kwinrc;
}

function readKwinrc(e) {
    return fs.readFileSync(path.join(e.xdgConfig, "kwinrc"), "utf8");
}

function installPackagedWatcherAndBootstrap(e, dest) {
    const tools = path.join(dest, "contents", "tools");
    run(e, path.join(tools, "native-arrows.sh"), ["takeover"]);
    const stateDir = path.join(e.xdgState, "dinamic-win11-tiling");
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
        path.join(stateDir, "bootstrap.ini"),
        "[bootstrap]\ndone=true\nmode=takeover\nwatcher=triggered\n"
    );
    run(e, path.join(tools, "restore-watch.sh"), ["install"]);
    return { tools, stateDir };
}

test("runtime helpers ship in the package and scripts stop using qdbus6/dbus-send", () => {
    // Issue #12: the KDE Store package must be self-contained; development
    // wrappers only copy files and call the packaged helpers.
    assert.match(installSh, /contents\/tools/);
    assert.match(installSh, /restore-watch\.sh/);
    assert.match(installSh, /native-arrows\.sh/);
    assert.match(installSh, /start-script/);
    assert.doesNotMatch(installSh, /qdbus6|dbus-send|org\.kde\.KWin\.reconfigure/);
    assert.match(uninstallSh, /contents\/tools/);
    assert.doesNotMatch(uninstallSh, /qdbus6|dbus-send|org\.kde\.KWin\.reconfigure/);

    assert.doesNotMatch(restoreWatchSh, /\$ROOT\/scripts/);
    assert.match(restoreWatchSh, /SELF_DIR=/);
    assert.match(restoreWatchSh, /native-arrows\.sh/);
    assert.match(restoreWatchSh, /restore-watch\.sh/);
    assert.match(restoreWatchSh, /installed=%s/);

    assert.match(nativeArrowsSh, /STATE_INI=.*native-arrow-shortcuts\.ini/);
    assert.match(nativeArrowsSh, /STATE_TSV=.*native-arrow-shortcuts\.tsv/);
    assert.match(nativeArrowsSh, /start-script\)/);
    assert.match(nativeArrowsSh, /max_attempts="\$\{DINAMIC_RESTORE_ATTEMPTS:-50\}"/);
    assert.doesNotMatch(nativeArrowsSh, /for \(\(attempt = 1; attempt <= 50; attempt\+\+\)\); do/);
    assert.doesNotMatch(restoreWatchSh, /PathChanged=\$SCRIPTS_DIR/);
    assert.doesNotMatch(restoreWatchSh, /PathChanged=\$(DEST|CONFIG_HOME)/);
    assert.match(restoreWatchSh, /path_dest="\$\(systemd_path "\$DEST"\)"/);
    assert.match(restoreWatchSh, /path_kwinrc="\$\(systemd_path "\$CONFIG_HOME\/kwinrc"\)"/);
    assert.match(restoreWatchSh, /exec_helper="\$\(systemd_exec_arg "\$HELPER"\)"/);
});

test("install --replace-old clears legacy win11-snap-overlay shortcuts", () => {
    // The old plugin's actions stay autoloaded under the "kwin" component and
    // keep grabbing Esc/Return/arrows/digits unless their persisted keys are
    // neutralized and the live actions unregistered.
    assert.match(nativeArrowsSh, /LEGACY_ACTION_PREFIX="Windows 11 Snap Overlay:"/);
    assert.match(nativeArrowsSh, /^reset_legacy\(\) \{/m);
    assert.match(nativeArrowsSh, /unregister "kwin" "\$action"/);
    assert.match(installSh, /reset-legacy/);
});

test("store package bootstraps its watcher and KCM removal restores shortcuts", (t) => {
    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    const kwinrc = writeKwinrc(e, true);
    const { stateDir } = installPackagedWatcherAndBootstrap(e, dest);

    let kg = readKGlobalAccel(e);
    for (const name of NATIVE_NAMES) {
        assert.deepEqual(kg.actions[name], [], `${name} must be freed by takeover`);
    }
    const backupIni = fs.readFileSync(
        path.join(stateDir, "native-arrow-shortcuts.ini"),
        "utf8"
    );
    assert.match(backupIni, /Window_Quick_Tile_Left=285212690:0:0:0/);
    assert.match(backupIni, /Window_to_Next_Screen=318767124:0:0:0/);

    const unitDir = path.join(e.xdgConfig, "systemd", "user");
    const pathUnit = path.join(unitDir, "dinamic-win11-tiling-restore.path");
    const serviceUnit = path.join(unitDir, "dinamic-win11-tiling-restore.service");
    const helperDir = path.join(e.xdgData, "dinamic-win11-tiling");
    assert.ok(fs.existsSync(pathUnit), "watcher path unit must be installed");
    assert.ok(fs.existsSync(serviceUnit), "watcher service unit must be installed");
    const serviceText = fs.readFileSync(serviceUnit, "utf8");
    assert.ok(
        serviceText.includes(`ExecStart=/bin/bash "${helperDir}/native-arrows.sh" auto-restore`),
        "service unit must run the copied helper, not the repository"
    );
    for (const line of ["NoNewPrivileges=yes", "UMask=0077", "PrivateTmp=yes"]) {
        assert.ok(serviceText.includes(line), `watcher service must set ${line}`);
    }
    const pathText = fs.readFileSync(pathUnit, "utf8");
    assert.ok(
        pathText.includes(`PathChanged=${dest}`),
        "path unit must watch the package directory"
    );
    assert.ok(
        !pathText.includes(`PathChanged=${path.dirname(dest)}\n`),
        "path unit must not watch the whole kwin/scripts directory"
    );
    assert.ok(fs.existsSync(path.join(helperDir, "native-arrows.sh")));
    assert.ok(fs.existsSync(path.join(helperDir, "restore-watch.sh")));
    assert.match(
        fs.readFileSync(path.join(stateDir, "watcher.ini"), "utf8"),
        /installed=true/
    );
    assert.ok(
        readCalls(e).some((call) => call.tool === "systemctl"
            && call.argv.includes("enable")),
        "watcher must be enabled with systemctl --user"
    );

    // KCM/KPackage uninstall removes the package directory but leaves the
    // plugin enabled in kwinrc; the watcher service runs auto-restore.
    fs.rmSync(dest, { recursive: true, force: true });
    run(e, path.join(helperDir, "native-arrows.sh"), ["auto-restore"]);

    kg = readKGlobalAccel(e);
    for (const name of NATIVE_NAMES) {
        assert.deepEqual(
            kg.actions[name],
            DEFAULT_NATIVE_KEYS[name],
            `${name} must be restored after removal`
        );
    }
    assert.equal(readKWinState(e).loaded, false, "script must be unloaded");
    const calls = readCalls(e);
    assert.ok(calls.some((call) => call.tool === "gdbus"
        && call.argv.some((arg) => arg.endsWith(".unloadScript"))
        && call.argv.some((arg) => arg === "dinamic-win11-tiling")));
    assert.ok(kg.unregistered.some((entry) =>
        entry.includes("Dinamic Win11 Tiling: Show snap layouts")));
    assert.match(readKwinrc(e), /dinamic-win11-tilingEnabled=false/);
    assert.equal(fs.existsSync(pathUnit), false);
    assert.equal(fs.existsSync(serviceUnit), false);
    assert.equal(fs.existsSync(helperDir), false);
    assert.equal(
        fs.existsSync(path.join(stateDir, "native-arrow-shortcuts.ini")),
        false
    );
    assert.equal(fs.existsSync(path.join(stateDir, "bootstrap.ini")), false);
    assert.equal(fs.existsSync(path.join(stateDir, "watcher.ini")), false);
});

test("KCM disable restores shortcuts and clears markers while keeping files", (t) => {
    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    writeKwinrc(e, true);
    const { stateDir } = installPackagedWatcherAndBootstrap(e, dest);

    writeKwinrc(e, false);
    const helperDir = path.join(e.xdgData, "dinamic-win11-tiling");
    run(e, path.join(helperDir, "native-arrows.sh"), ["auto-restore"]);

    const kg = readKGlobalAccel(e);
    for (const name of NATIVE_NAMES) {
        assert.deepEqual(kg.actions[name], DEFAULT_NATIVE_KEYS[name]);
    }
    assert.ok(fs.existsSync(path.join(dest, "metadata.json")),
        "disabled package files must not be removed");
    assert.match(readKwinrc(e), /dinamic-win11-tilingEnabled=false/);
    const unitDir = path.join(e.xdgConfig, "systemd", "user");
    assert.equal(
        fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.path")),
        false
    );
    assert.equal(
        fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.service")),
        false
    );
    assert.equal(fs.existsSync(helperDir), false);
    assert.equal(fs.existsSync(path.join(stateDir, "native-arrow-shortcuts.ini")), false);
    assert.equal(fs.existsSync(path.join(stateDir, "bootstrap.ini")), false);
    assert.equal(fs.existsSync(path.join(stateDir, "watcher.ini")), false);
});

test("legacy TSV backups are still restored", (t) => {
    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    const cleared = {};
    for (const name of NATIVE_NAMES) {
        cleared[name] = [];
    }
    fs.writeFileSync(
        path.join(e.fakeState, "kglobalaccel.json"),
        JSON.stringify({ actions: cleared, unregistered: [] })
    );
    const stateDir = path.join(e.xdgState, "dinamic-win11-tiling");
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(
        path.join(stateDir, "native-arrow-shortcuts.tsv"),
        [
            "Window Quick Tile Left\t[([285212690, 0, 0, 0],)]",
            "Window Quick Tile Right\t[([285212692, 0, 0, 0],)]",
            "Window Quick Tile Top\t[([285212691, 0, 0, 0],)]",
            "Window Quick Tile Bottom\t[([285212693, 0, 0, 0],)]",
            "Window to Previous Screen\t[([318767122, 0, 0, 0],)]",
            "Window to Next Screen\t[([318767124, 0, 0, 0],)]",
            "",
        ].join("\n")
    );
    run(e, path.join(dest, "contents/tools/native-arrows.sh"), ["restore"]);
    const kg = readKGlobalAccel(e);
    for (const name of NATIVE_NAMES) {
        assert.deepEqual(kg.actions[name], DEFAULT_NATIVE_KEYS[name]);
    }
    assert.equal(fs.existsSync(path.join(stateDir, "native-arrow-shortcuts.tsv")), false);
});

test("native shortcut restore batches pending actions inside one bounded window", (t) => {
    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    const stateDir = path.join(e.xdgState, "dinamic-win11-tiling");
    fs.mkdirSync(stateDir, { recursive: true });
    const cleared = {};
    for (const name of NATIVE_NAMES) {
        cleared[name] = [];
    }
    fs.writeFileSync(
        path.join(e.fakeState, "kglobalaccel.json"),
        JSON.stringify({ actions: cleared, unregistered: [] })
    );
    const iniFile = path.join(stateDir, "native-arrow-shortcuts.ini");
    const before = "[native-shortcuts]\nWindow_Quick_Tile_Left=285212690:0:0:0\n";
    fs.writeFileSync(iniFile, before);
    fs.writeFileSync(
        path.join(stateDir, "bootstrap.ini"),
        "[bootstrap]\ndone=true\nmode=takeover\n"
    );

    const result = runRaw(
        e,
        path.join(dest, "contents/tools/native-arrows.sh"),
        ["restore"],
        {
            FAKE_KGLOBALACCEL_STUCK: "1",
            DINAMIC_RESTORE_ATTEMPTS: "2",
            DINAMIC_RESTORE_INTERVAL: "0",
        }
    );
    assert.equal(result.status, 1, "stuck KGlobalAccel must fail restore");
    assert.match(result.stderr, /no se pudo restaurar/);
    assert.equal(
        fs.readFileSync(iniFile, "utf8"),
        before,
        "restore must preserve backups when an action cannot be recovered"
    );
    assert.ok(
        fs.existsSync(path.join(stateDir, "bootstrap.ini")),
        "bootstrap marker must remain for a retry"
    );
    const setCalls = readCalls(e).filter((call) => call.tool === "gdbus"
        && call.argv.some((arg) => arg.endsWith("setForeignShortcutKeys")));
    // Initial apply + one re-apply pass (attempt 2 only verifies) for 1 action.
    assert.equal(setCalls.length, 2,
        "pending actions must be retried as a batch, not 50 times per action");
});

test("watcher unit escaping handles spaces, quotes, % $ ; , = in user paths", (t) => {
    const e = makeEnvironment(t);
    const weird = path.join(e.root, 'weird %h "q" \\ $x ; , =');
    const xdgConfig = path.join(weird, "config");
    const xdgData = path.join(weird, "data");
    const xdgState = path.join(weird, "state");
    const script = path.join(repoRoot, "contents/tools/restore-watch.sh");
    run(e, script, ["install"], {
        XDG_CONFIG_HOME: xdgConfig,
        XDG_DATA_HOME: xdgData,
        XDG_STATE_HOME: xdgState,
    });

    const unitDir = path.join(xdgConfig, "systemd", "user");
    const serviceText = fs.readFileSync(
        path.join(unitDir, "dinamic-win11-tiling-restore.service"), "utf8"
    );
    const pathText = fs.readFileSync(
        path.join(unitDir, "dinamic-win11-tiling-restore.path"), "utf8"
    );
    const helper = path.join(xdgData, "dinamic-win11-tiling/native-arrows.sh");
    const dest = path.join(xdgData, "kwin/scripts/dinamic-win11-tiling");

    const quote = (value) => '"' + value
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/%/g, "%%") + '"';
    const execArg = (value) => quote(value.replace(/\$/g, "$$$$"));
    // PathChanged= is literal after systemd specifier expansion: only '%' is
    // doubled; quotes and backslashes stay as part of the path.
    const pathValue = (value) => value.replace(/%/g, "%%");

    assert.ok(serviceText.includes(`Environment=${quote("XDG_CONFIG_HOME=" + xdgConfig)}`));
    assert.ok(serviceText.includes(`Environment=${quote("XDG_DATA_HOME=" + xdgData)}`));
    assert.ok(serviceText.includes(`Environment=${quote("XDG_STATE_HOME=" + xdgState)}`));
    assert.ok(serviceText.includes(`ExecStart=/bin/bash ${execArg(helper)} auto-restore`));
    assert.ok(pathText.includes(`PathChanged=${pathValue(dest)}`));
    assert.ok(pathText.includes(`PathChanged=${pathValue(path.join(xdgConfig, "kwinrc"))}`));
    assert.match(
        fs.readFileSync(path.join(xdgState, "dinamic-win11-tiling/watcher.ini"), "utf8"),
        /installed=true/
    );
});

test("watcher refuses control characters in user paths without writing units", (t) => {
    const e = makeEnvironment(t);
    const badConfig = path.join(e.root, "bad\nconfig");
    const script = path.join(repoRoot, "contents/tools/restore-watch.sh");
    const result = run(e, script, ["install"], { XDG_CONFIG_HOME: badConfig });
    assert.match(result.stderr, /caracteres de control/);
    assert.equal(
        fs.existsSync(path.join(badConfig, "systemd/user/dinamic-win11-tiling-restore.service")),
        false
    );
    assert.match(
        fs.readFileSync(path.join(e.xdgState, "dinamic-win11-tiling/watcher.ini"), "utf8"),
        /installed=unsupported/
    );
});

test("watcher install degrades with a warning when systemd user is unavailable", (t) => {
    const e = makeEnvironment(t, { FAKE_SYSTEMD_DOWN: "1" });
    const dest = copyPackage(e);
    const result = run(e, path.join(dest, "contents/tools/restore-watch.sh"), ["install"]);
    assert.match(result.stderr, /systemd de usuario no disponible/);
    const stateDir = path.join(e.xdgState, "dinamic-win11-tiling");
    assert.match(
        fs.readFileSync(path.join(stateDir, "watcher.ini"), "utf8"),
        /installed=unsupported/
    );
    const unitDir = path.join(e.xdgConfig, "systemd", "user");
    assert.ok(fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.path")));
    assert.ok(fs.existsSync(path.join(e.xdgData, "dinamic-win11-tiling/native-arrows.sh")));
});

test("watcher refuses symlinked helper targets and hardens its service", (t) => {
    assert.match(restoreWatchSh, /^check_helper_targets\(\) \{/m);
    assert.match(restoreWatchSh, /if ! check_helper_targets; then/);
    assert.match(restoreWatchSh, /if \[\[ -L "\$HELPER_DIR" \]\]/);
    assert.match(restoreWatchSh, /! -O "\$HELPER_DIR"/);
    assert.match(restoreWatchSh, /if \[\[ -L "\$path" \]\]; then/);
    assert.match(restoreWatchSh, /! -f "\$path" \|\| ! -O "\$path"/);
    assert.ok(
        restoreWatchSh.indexOf("if ! check_helper_targets; then")
            < restoreWatchSh.indexOf('install -d -m 0700 "$HELPER_DIR"'),
        "helper checks must run before creating/copying helpers"
    );
    for (const line of ["NoNewPrivileges=yes", "UMask=0077", "PrivateTmp=yes"]) {
        assert.ok(restoreWatchSh.includes(line), `watcher unit must set ${line}`);
    }

    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    const script = path.join(dest, "contents/tools/restore-watch.sh");
    const helperDir = path.join(e.xdgData, "dinamic-win11-tiling");
    const outside = path.join(e.root, "outside");
    const unitDir = path.join(e.xdgConfig, "systemd", "user");
    const stateFile = path.join(e.xdgState, "dinamic-win11-tiling", "watcher.ini");
    fs.mkdirSync(outside);

    // A symlinked helper directory must be rejected before writing helpers
    // or units.
    fs.symlinkSync(outside, helperDir, "dir");
    let result = runRaw(e, script, ["install"]);
    assert.equal(result.status, 0);
    assert.match(result.stderr, /enlace simbólico/);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(
        fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.path")),
        false
    );
    assert.equal(
        fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.service")),
        false
    );
    assert.match(fs.readFileSync(stateFile, "utf8"), /installed=unsupported/);

    // A symlinked helper file must also be rejected without touching its
    // target or copying the other helper.
    fs.unlinkSync(helperDir);
    fs.mkdirSync(helperDir, { mode: 0o700 });
    const victim = path.join(outside, "victim.sh");
    fs.writeFileSync(victim, "original\n");
    fs.symlinkSync(victim, path.join(helperDir, "native-arrows.sh"));
    result = runRaw(e, script, ["install"]);
    assert.equal(result.status, 0);
    assert.match(result.stderr, /enlace simbólico/);
    assert.equal(fs.readFileSync(victim, "utf8"), "original\n");
    assert.equal(fs.existsSync(path.join(helperDir, "restore-watch.sh")), false);
    assert.equal(
        fs.existsSync(path.join(unitDir, "dinamic-win11-tiling-restore.service")),
        false
    );
    assert.match(fs.readFileSync(stateFile, "utf8"), /installed=unsupported/);
});

test("helper copies and state rewrites use private temp files and preserve modes", (t) => {
    assert.match(nativeArrowsSh, /umask 077/);
    assert.match(nativeArrowsSh, /trap cleanup_temps EXIT/);
    assert.match(nativeArrowsSh, /^preserve_mode\(\) \{$/m);
    assert.match(nativeArrowsSh, /chmod --reference/);
    assert.match(nativeArrowsSh, /tmp="\$\(mktemp "\$template"\)"/);
    assert.equal((nativeArrowsSh.match(/\bmktemp\b/g) || []).length, 1);
    assert.doesNotMatch(nativeArrowsSh, /mv "\$tmp"/);
    assert.match(restoreWatchSh, /umask 077/);
    assert.match(restoreWatchSh, /install -d -m 0700 "\$HELPER_DIR"/);
    assert.match(restoreWatchSh, /install -m 0700 "\$SELF_DIR\/native-arrows\.sh" "\$HELPER"/);
    assert.match(restoreWatchSh, /install -m 0700 "\$SELF_DIR\/restore-watch\.sh" "\$HELPER_WATCH"/);

    const e = makeEnvironment(t);
    const dest = copyPackage(e);
    const helperDir = path.join(e.xdgData, "dinamic-win11-tiling");
    run(e, path.join(dest, "contents/tools/restore-watch.sh"), ["install"]);
    assert.equal(fs.statSync(helperDir).mode & 0o777, 0o700);
    assert.equal(
        fs.statSync(path.join(helperDir, "native-arrows.sh")).mode & 0o777,
        0o700
    );
    assert.equal(
        fs.statSync(path.join(helperDir, "restore-watch.sh")).mode & 0o777,
        0o700
    );

    // Force the awk fallback (no kreadconfig6/kwriteconfig6) and a failed
    // restore so both the INI delete and the legacy TSV rewrite run and remain
    // on disk. Temp files must be gone and both files keep their original mode.
    for (const tool of ["kwriteconfig6", "kreadconfig6"]) {
        fs.rmSync(path.join(e.bin, tool), { force: true });
    }
    const stateDir = path.join(e.xdgState, "dinamic-win11-tiling");
    fs.mkdirSync(stateDir, { recursive: true });
    const cleared = {};
    for (const name of NATIVE_NAMES) {
        cleared[name] = [];
    }
    fs.writeFileSync(
        path.join(e.fakeState, "kglobalaccel.json"),
        JSON.stringify({ actions: cleared, unregistered: [] })
    );
    const tsv = path.join(stateDir, "native-arrow-shortcuts.tsv");
    const ini = path.join(stateDir, "native-arrow-shortcuts.ini");
    const tsvText = `Window Quick Tile Left\t[(${DEFAULT_NATIVE_KEYS["Window Quick Tile Left"]
        .map((seq) => `[${seq.join(", ")}],`).join(" ")})]\n`;
    fs.writeFileSync(tsv, tsvText, { mode: 0o640 });
    fs.chmodSync(tsv, 0o640);
    fs.writeFileSync(ini, "[native-shortcuts]\nWindow_Quick_Tile_Right=\n", {
        mode: 0o640,
    });
    fs.chmodSync(ini, 0o640);
    fs.rmSync(path.join(stateDir, "watcher.ini"), { force: true });

    const result = runRaw(e, path.join(dest, "contents/tools/native-arrows.sh"), ["restore"], {
        FAKE_KGLOBALACCEL_STUCK: "1",
        DINAMIC_RESTORE_ATTEMPTS: "2",
        DINAMIC_RESTORE_INTERVAL: "0",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no se pudo restaurar/);
    assert.equal(fs.statSync(tsv).mode & 0o777, 0o640);
    assert.equal(fs.statSync(ini).mode & 0o777, 0o640);
    assert.equal(fs.readFileSync(tsv, "utf8"), tsvText);
    assert.doesNotMatch(fs.readFileSync(ini, "utf8"), /Window_Quick_Tile_Right/);
    assert.deepEqual(fs.readdirSync(stateDir).sort(), [
        "native-arrow-shortcuts.ini",
        "native-arrow-shortcuts.tsv",
    ]);

    // reset-script uses the same registered temp helper for its action list.
    const resetScript = nativeArrowsSh.match(/^reset_script\(\) \{[\s\S]*?\n\}/m);
    assert.ok(resetScript, "reset_script must exist");
    assert.match(resetScript[0], /new_temp "\$\{TMPDIR:-\/tmp\}\/dinamic-script-actions\.XXXXXX"/);
    assert.match(resetScript[0], /rm -f "\$tmp"/);
});
