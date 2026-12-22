import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const tmpFile = path.join(os.tmpdir(), `antisky-state-test-${process.pid}.mjs`);
await build({
  entryPoints: [path.join(process.cwd(), "src/core/state.ts")],
  outfile: tmpFile,
  bundle: true,
  format: "esm",
  platform: "node",
});

try {
  const { migrateSettings, normalizeRightActions, DEFAULT_RIGHT_ACTIONS } = await import(
    pathToFileURL(tmpFile).href
  );

  console.log("Running runtime state.json migration tests against src/core/state.ts...\n");

  // 1. Legacy v1 vertical dock config -> cleanly migrates to horizontal bottom without losing user folders/replaceTaskbar
  {
    const legacyV1 = {
      pos: "left",
      autoHideMode: "line",
      auto: true,
      off: true,
      col: true,
      replaceTaskbar: true,
      githubRepo: "antisky-stack/antisky-dock",
      appFolders: [{ id: "f1", name: "Games", apps: [{ id: "a1", name: "Steam", path: "C:\\steam.exe" }] }],
    };
    const next = migrateSettings(legacyV1);
    assert.equal(next.pos, "bottom", "Legacy left edge must migrate to bottom");
    assert.equal(next.autoHideMode, "off", "Removed line autoHideMode must reset to off");
    assert.equal(next.off, false, "Dock must never boot stuck off");
    assert.equal(next.col, false, "Dock must never boot stuck collapsed");
    assert.equal(next.replaceTaskbar, true, "User replaceTaskbar preference must be preserved");
    assert.equal(next.githubRepo, "antisky-stack/AntiSky-Dock-Pro-v2", "Legacy repo must upgrade to Pro-v2");
    assert.equal(next.appFolders.length, 1, "User app folders must be preserved");
    assert.deepEqual(next.rightActions, DEFAULT_RIGHT_ACTIONS, "Missing rightActions must default cleanly");
    console.log("  [PASS] Legacy v1 vertical/line/old-repo state.json migrates safely");
  }

  // 2. Corrupt or partial rightActions -> deduplicates & strips unknown IDs
  {
    const normalized = normalizeRightActions(["settings", "unknown_btn", "notif", "settings", 123]);
    assert.deepEqual(normalized, ["settings", "notif"]);
    assert.deepEqual(normalizeRightActions(undefined), DEFAULT_RIGHT_ACTIONS);
    console.log("  [PASS] normalizeRightActions filters invalid/duplicate entries");
  }

  // 3. Top edge stays top; null/empty config returns valid defaults
  {
    const topCfg = migrateSettings({ pos: "top", th: "catppuccin", dynamicIsland: true });
    assert.equal(topCfg.pos, "top");
    assert.equal(topCfg.th, "catppuccin");
    assert.equal(topCfg.dynamicIsland, true);

    const emptyCfg = migrateSettings(null);
    assert.equal(emptyCfg.schemaVersion, 2);
    assert.equal(emptyCfg.pos, "bottom");
    console.log("  [PASS] Valid top-edge & empty state.json hydrate cleanly");
  }

  console.log("\nAll state.json migration tests passed!");
} finally {
  fs.rmSync(tmpFile, { force: true });
}
