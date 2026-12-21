// Minimal fake versions of the command line tools used by the packaged
// install/uninstall helpers. Selected through FAKE_TOOL and backed by JSON/INI
// files under FAKE_STATE_DIR so tests never touch the real user session.
import fs from "node:fs";
import path from "node:path";

const tool = process.env.FAKE_TOOL;
const stateDir = process.env.FAKE_STATE_DIR;
if (!tool || !stateDir) {
    console.error("fake-tool: FAKE_TOOL and FAKE_STATE_DIR are required");
    process.exit(2);
}
fs.mkdirSync(stateDir, { recursive: true });

const argv = process.argv.slice(2);
fs.appendFileSync(
    path.join(stateDir, "calls.log"),
    JSON.stringify({ tool, argv }) + "\n"
);

function statePath(name) {
    return path.join(stateDir, name);
}

function loadJson(name, fallback) {
    const file = statePath(name);
    if (!fs.existsSync(file)) {
        return fallback;
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
}

function saveJson(name, value) {
    fs.writeFileSync(statePath(name), JSON.stringify(value, null, 2));
}

function parseIni(text) {
    const groups = new Map();
    let current = null;
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith(";")) {
            continue;
        }
        const groupMatch = line.match(/^\[(.*)\]$/);
        if (groupMatch) {
            current = groupMatch[1];
            if (!groups.has(current)) {
                groups.set(current, []);
            }
            continue;
        }
        const eq = line.indexOf("=");
        if (eq < 0 || current === null) {
            continue;
        }
        groups.get(current).push([line.slice(0, eq), line.slice(eq + 1)]);
    }
    return groups;
}

function serializeIni(groups) {
    let out = "";
    for (const [group, entries] of groups) {
        out += `[${group}]\n`;
        for (const [key, value] of entries) {
            out += `${key}=${value}\n`;
        }
        out += "\n";
    }
    return out;
}

function readFileArg(args) {
    let file = null;
    let group = null;
    let key = null;
    let del = false;
    let value = null;
    for (let i = 0; i < args.length; i++) {
        switch (args[i]) {
        case "--file":
            file = args[++i];
            break;
        case "--group":
            group = args[++i];
            break;
        case "--key":
            key = args[++i];
            break;
        case "--delete":
            del = true;
            break;
        case "--default":
            value = args[++i];
            break;
        default:
            value = args[i];
            break;
        }
    }
    return { file, group, key, del, value };
}

function runKwriteconfig6() {
    const { file, group, key, del, value } = readFileArg(argv);
    if (!file || !group || !key) {
        process.exit(2);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const groups = fs.existsSync(file)
        ? parseIni(fs.readFileSync(file, "utf8"))
        : new Map();
    if (del) {
        const entries = groups.get(group);
        if (entries) {
            const kept = entries.filter(([k]) => k !== key);
            if (kept.length === 0) {
                groups.delete(group);
            } else {
                groups.set(group, kept);
            }
        }
    } else {
        if (!groups.has(group)) {
            groups.set(group, []);
        }
        const entries = groups.get(group);
        const index = entries.findIndex(([k]) => k === key);
        if (index >= 0) {
            entries[index][1] = value ?? "";
        } else {
            entries.push([key, value ?? ""]);
        }
    }
    fs.writeFileSync(file, serializeIni(groups));
}

function runKreadconfig6() {
    const { file, group, key, value } = readFileArg(argv);
    const fallback = value ?? "";
    if (!file || !fs.existsSync(file)) {
        process.stdout.write(fallback);
        return;
    }
    const groups = parseIni(fs.readFileSync(file, "utf8"));
    const entries = groups.get(group) || [];
    const found = entries.find(([k]) => k === key);
    process.stdout.write(found ? found[1] : fallback);
}

const DEFAULT_NATIVE_ACTIONS = {
    "Window Quick Tile Left": [[285212690, 0, 0, 0]],
    "Window Quick Tile Right": [[285212692, 0, 0, 0]],
    "Window Quick Tile Top": [[285212691, 0, 0, 0]],
    "Window Quick Tile Bottom": [[285212693, 0, 0, 0]],
    "Window to Previous Screen": [[318767122, 0, 0, 0]],
    "Window to Next Screen": [[318767124, 0, 0, 0]],
};

function parseActionName(actionId) {
    const matches = [...actionId.matchAll(/'([^']*)'/g)].map((m) => m[1]);
    return matches.length >= 2 ? matches[1] : actionId;
}

function formatKeys(keys) {
    if (!keys || keys.length === 0) {
        return "(@a(ai) [],)";
    }
    const sequences = keys
        .map((seq) => `([${seq.join(", ")}],)`)
        .join(", ");
    return `([${sequences}],)`;
}

function parseKeysLiteral(literal) {
    if (literal.includes("@a(ai)") || literal.trim() === "[]") {
        return [];
    }
    const numbers = [...literal.matchAll(/\d+/g)].map((m) => Number(m[0]));
    const keys = [];
    for (let i = 0; i + 3 < numbers.length; i += 4) {
        keys.push(numbers.slice(i, i + 4));
    }
    return keys;
}

function optionValue(args, option) {
    const index = args.indexOf(option);
    return index >= 0 ? args[index + 1] : null;
}

function runGdbus() {
    const dest = optionValue(argv, "--dest");
    const method = optionValue(argv, "--method") || "";
    const methodName = method.split(".").pop();
    const methodIndex = argv.indexOf("--method");
    const args = methodIndex >= 0 ? argv.slice(methodIndex + 2) : [];

    if (dest === "org.kde.kglobalaccel") {
        const data = loadJson("kglobalaccel.json", {
            actions: structuredClone(DEFAULT_NATIVE_ACTIONS),
            unregistered: [],
        });
        switch (methodName) {
        case "shortcutKeys": {
            const name = parseActionName(args[0]);
            process.stdout.write(formatKeys(data.actions[name] || []) + "\n");
            return;
        }
        case "setForeignShortcutKeys": {
            if (process.env.FAKE_KGLOBALACCEL_STUCK === "1") {
                process.stdout.write("()\n");
                return;
            }
            const name = parseActionName(args[0]);
            data.actions[name] = parseKeysLiteral(args[1]);
            saveJson("kglobalaccel.json", data);
            process.stdout.write("()\n");
            return;
        }
        case "setForeignShortcut": {
            const name = parseActionName(args[0]);
            const numbers = [...(args[1] || "").matchAll(/\d+/g)]
                .map((m) => Number(m[0]));
            data.actions[name] = numbers.length
                ? [numbers.slice(0, 4)]
                : [];
            saveJson("kglobalaccel.json", data);
            process.stdout.write("()\n");
            return;
        }
        case "unregister": {
            data.unregistered.push(`${args[0]}:${args[1]}`);
            saveJson("kglobalaccel.json", data);
            process.stdout.write("(true,)\n");
            return;
        }
        case "allActionsForComponent": {
            process.stdout.write("(@aas [],)\n");
            return;
        }
        default:
            process.stderr.write(`fake gdbus: unsupported KGlobalAccel.${methodName}\n`);
            process.exit(1);
        }
    }

    if (dest === "org.kde.KWin") {
        const state = loadJson("kwin.json", { loaded: true });
        switch (methodName) {
        case "isScriptLoaded":
            process.stdout.write(`(${state.loaded ? "true" : "false"},)\n`);
            return;
        case "unloadScript":
            state.loaded = false;
            saveJson("kwin.json", state);
            process.stdout.write("()\n");
            return;
        case "start":
            state.loaded = true;
            saveJson("kwin.json", state);
            process.stdout.write("()\n");
            return;
        default:
            process.stderr.write(`fake gdbus: unsupported KWin.${methodName}\n`);
            process.exit(1);
        }
    }

    process.stderr.write(`fake gdbus: unsupported destination ${dest}\n`);
    process.exit(1);
}

function runSystemctl() {
    if (process.env.FAKE_SYSTEMD_DOWN === "1") {
        process.exit(1);
    }
    const args = argv.filter((arg) => arg !== "--user");
    const command = args[0] || "";
    if (command === "show-environment") {
        process.stdout.write(`HOME=${process.env.HOME || ""}\n`);
        return;
    }
    if (command === "daemon-reload"
            || command === "enable"
            || command === "disable") {
        process.stdout.write("");
        return;
    }
    process.stderr.write(`fake systemctl: unsupported ${argv.join(" ")}\n`);
    process.exit(1);
}

switch (tool) {
case "gdbus":
    runGdbus();
    break;
case "kwriteconfig6":
    runKwriteconfig6();
    break;
case "kreadconfig6":
    runKreadconfig6();
    break;
case "systemctl":
    runSystemctl();
    break;
default:
    process.stderr.write(`fake-tool: unknown tool ${tool}\n`);
    process.exit(2);
}
