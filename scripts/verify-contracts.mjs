import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
let failures = 0;

function pass(msg) {
  console.log(`  [PASS] ${msg}`);
}

function fail(msg) {
  console.error(`  [FAIL] ${msg}`);
  failures++;
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function walk(dir, extList) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "target" || entry.name === "dist") continue;
      out.push(...walk(full, extList));
    } else if (extList.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

console.log("Running antiSky Dock Pro 2 contract verification...\n");

// 1. Version consistency across all 4 sources of truth
{
  const pkgVer = JSON.parse(read("package.json")).version;
  const tauriVer = JSON.parse(read("src-tauri/tauri.conf.json")).version;
  const cargoMatch = read("src-tauri/Cargo.toml").match(/^version\s*=\s*"([^"]+)"/m);
  const cargoVer = cargoMatch ? cargoMatch[1] : null;
  const uiMatch = read("src/windows/settings/ui-helpers.ts").match(/APP_VERSION\s*=\s*"([^"]+)"/);
  const uiVer = uiMatch ? uiMatch[1] : null;

  if (pkgVer && pkgVer === tauriVer && pkgVer === cargoVer && pkgVer === uiVer) {
    pass(`Version synchronized across all 4 files: v${pkgVer}`);
  } else {
    fail(`Version mismatch: package.json=${pkgVer}, tauri.conf.json=${tauriVer}, Cargo.toml=${cargoVer}, ui-helpers.ts=${uiVer}`);
  }
}

// 2. Window label lifecycle integrity (every get_webview_window label must be pre-created or lazy-created)
{
  const tauriConf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const declared = new Set((tauriConf.app?.windows || []).map((w) => w.label));
  const rustFiles = walk(path.join(root, "src-tauri/src"), [".rs"]);

  for (const f of rustFiles) {
    const txt = fs.readFileSync(f, "utf8");
    const builderRe = /WebviewWindowBuilder::new\s*\([\s\S]*?,\s*"([^"]+)"\s*,/g;
    for (const m of txt.matchAll(builderRe)) {
      declared.add(m[1]);
    }
  }

  const orphans = [];
  for (const f of rustFiles) {
    const txt = fs.readFileSync(f, "utf8");
    const getRe = /get_webview_window\(\s*"([^"]+)"\s*\)/g;
    for (const m of txt.matchAll(getRe)) {
      if (!declared.has(m[1])) {
        orphans.push(`${path.relative(root, f)} -> "${m[1]}"`);
      }
    }
  }

  if (orphans.length === 0) {
    pass(`All Rust get_webview_window() labels match a valid window creator (${[...declared].sort().join(", ")})`);
  } else {
    fail(`Orphan get_webview_window() labels found (never created): ${orphans.join("; ")}`);
  }
}

// 3. Unified audio:spectrum IPC contract (must use listenAudioSpectrum)
{
  const tsFiles = walk(path.join(root, "src"), [".ts"]);
  const violations = [];
  for (const f of tsFiles) {
    const rel = path.relative(root, f).replace(/\\/g, "/");
    if (rel === "src/core/tauri-bridge.ts") continue;
    const txt = fs.readFileSync(f, "utf8");
    if (/safeListen[\s\S]{0,40}["']audio:spectrum["']/.test(txt)) {
      violations.push(rel);
    }
  }
  if (violations.length === 0) {
    pass("All audio:spectrum consumers use unified listenAudioSpectrum() (normalized 0.0..1.0)");
  } else {
    fail(`Raw safeListen("audio:spectrum") found outside tauri-bridge.ts: ${violations.join(", ")}`);
  }
}

// 4. Every data-r slider in settings/tabs/*.ts must be handled in settings/range-handler.ts or settings/main.ts
{
  const tabFiles = walk(path.join(root, "src/windows/settings/tabs"), [".ts"]);
  const handlersSrc =
    read("src/windows/settings/main.ts") + "\n" + read("src/windows/settings/range-handler.ts");
  const missing = [];
  for (const f of tabFiles) {
    const txt = fs.readFileSync(f, "utf8");
    for (const m of txt.matchAll(/data-r="([^"]+)"/g)) {
      const key = m[1];
      if (!handlersSrc.includes(`"${key}"`) && !handlersSrc.includes(`${key}:`)) {
        missing.push(`${path.basename(f)} -> data-r="${key}"`);
      }
    }
  }
  if (missing.length === 0) {
    pass("All Settings range sliders (data-r) are wired in settings/range-handler.ts");
  } else {
    fail(`Unwired Settings sliders: ${missing.join(", ")}`);
  }
}

// 5. Every Appearance theme in ui-helpers.ts must have a palette in pro2.css
{
  const uiHelpers = read("src/windows/settings/ui-helpers.ts");
  const pro2Css = read("src/styles/pro2.css");
  const thBlock = uiHelpers.match(/export const TH[\s\S]*?=\s*\[([\s\S]*?)\];/);
  const themes = thBlock ? [...thBlock[1].matchAll(/\[\s*"([^"]+)"/g)].map((m) => m[1]) : [];
  const missingThemes = themes.filter((th) => !pro2Css.includes(`[data-th="${th}"]`));
  if (themes.length >= 7 && missingThemes.length === 0) {
    pass(`All ${themes.length} Appearance themes have Pro 2 palettes in pro2.css (${themes.join(", ")})`);
  } else {
    fail(`Themes missing from pro2.css: ${missingThemes.join(", ")}`);
  }
}

// 6. Legacy state.json migration safety invariants (compile-free behavioral check on built dist or source)
{
  const stateSrc = read("src/core/state.ts");
  const checks = [
    ["pos !== \"top\" && merged.pos !== \"bottom\"", "Forces legacy left/right pos back to horizontal bottom"],
    ["antisky-stack/AntiSky-Dock-Pro-v2", "Migrates legacy antisky-dock repo URL to Pro-v2"],
    ["normalizeRightActions(raw?.rightActions)", "Normalizes missing/corrupt rightActions on upgrade"],
  ];
  const bad = checks.filter(([needle]) => !stateSrc.includes(needle)).map(([, desc]) => desc);
  if (bad.length === 0) {
    pass("Legacy state.json migration guards verified in src/core/state.ts");
  } else {
    fail(`Missing state.json migration guards: ${bad.join("; ")}`);
  }
}

// 7. Zero UTF-8 mojibake corruption across all source files (prevents Windows-1252/UTF-8 double-encoding)
{
  const mojibakeRe = /Ã[\u0080-\u00bf]|Ä[\u0080-\u00bf]|áº|á»|Æ°|Æ¡|â€|â†|âœ|âš|ðŸ|ï¸|\uFFFD/;
  const allFiles = [
    ...walk(path.join(root, "src"), [".ts", ".css"]),
    ...walk(path.join(root, "src-tauri/src"), [".rs"]),
    ...fs
      .readdirSync(root)
      .filter((f) => f.endsWith(".html"))
      .map((f) => path.join(root, f)),
  ];
  const badFiles = [];
  for (const f of allFiles) {
    const txt = fs.readFileSync(f, "utf8");
    const lines = txt.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (mojibakeRe.test(lines[i])) {
        badFiles.push(`${path.relative(root, f)}:L${i + 1}`);
        break;
      }
    }
  }
  if (badFiles.length === 0) {
    pass("Zero UTF-8 mojibake detected across all TS, CSS, HTML & Rust source files");
  } else {
    fail(`UTF-8 mojibake detected in: ${badFiles.join(", ")}`);
  }
}

// 8. Alt+Tab exclusion guard: Dock & Island MUST use show_overlay_no_alttab(), never raw .show()
{
  const rustFiles = walk(path.join(root, "src-tauri/src"), [".rs"]);
  const forbiddenShowRe = /\b(?:dock|dock_w|island|isl)\.show\s*\(\s*\)/;
  const bad = [];
  for (const f of rustFiles) {
    const rel = path.relative(root, f).replace(/\\/g, "/");
    if (rel.endsWith("win/vibrancy.rs")) continue;
    const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (forbiddenShowRe.test(lines[i])) {
        bad.push(`${rel}:L${i + 1}`);
      }
    }
  }
  if (bad.length === 0) {
    pass("Dock & Island never call raw .show() (always use show_overlay_no_alttab to stay out of Alt+Tab)");
  } else {
    fail(`Raw .show() on Dock/Island would re-register them in Alt+Tab: ${bad.join(", ")}`);
  }
}

// 9. Settings click-selector guard: every data-dw-* button in settings/tabs/widget.ts must be wired in settings/main.ts
{
  const widgetTab = read("src/windows/settings/tabs/widget.ts");
  const settingsMain = read("src/windows/settings/main.ts");
  const emittedAttrs = [...new Set([...widgetTab.matchAll(/data-(dw-[a-z0-9-]+)=/g)].map((m) => m[1]))];
  const inputHandled = new Set(["dw-ink-pick", "dw-acc-pick"]);
  const missing = emittedAttrs.filter(
    (attr) => !inputHandled.has(attr) && !settingsMain.includes(`[data-${attr}]`)
  );
  if (missing.length === 0) {
    pass(`All ${emittedAttrs.length} Widget tab data-dw-* controls are wired in settings/main.ts`);
  } else {
    fail(`Unwired Widget tab data-dw-* selector(s) in settings/main.ts closest(): ${missing.join(", ")}`);
  }
}

// 10. IPC command contract: every safeInvoke("cmd") in TS must be registered in src-tauri/src/lib.rs
{
  const libRs = read("src-tauri/src/lib.rs");
  const handlerMatch = libRs.match(/tauri::generate_handler!\[([\s\S]*?)\]/);
  const registered = new Set();
  if (handlerMatch) {
    for (const m of handlerMatch[1].matchAll(/([a-z0-9_]+)\s*,/g)) {
      registered.add(m[1]);
    }
  }
  const tsFiles = walk(path.join(root, "src"), [".ts"]);
  const invoked = new Set();
  const missingCmds = [];
  for (const f of tsFiles) {
    const content = fs.readFileSync(f, "utf8");
    const rel = path.relative(root, f).replace(/\\/g, "/");
    for (const m of content.matchAll(/safeInvoke(?:<[^>]*>)?\(\s*"([a-z0-9_]+)"/g)) {
      const cmd = m[1];
      invoked.add(cmd);
      if (!registered.has(cmd)) {
        missingCmds.push(`${cmd} (${rel})`);
      }
    }
  }
  if (missingCmds.length === 0 && invoked.size > 0) {
    pass(`All ${invoked.size} frontend safeInvoke() IPC commands are registered in src-tauri/src/lib.rs`);
  } else {
    fail(`Unregistered safeInvoke() IPC command(s): ${[...new Set(missingCmds)].join(", ")}`);
  }
}

console.log("");
if (failures > 0) {
  console.error(`Contract verification failed with ${failures} error(s).`);
  process.exit(1);
}
console.log("All contract checks passed!");
