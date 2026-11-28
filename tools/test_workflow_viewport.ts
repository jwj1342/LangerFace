import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
const requireWeb = createRequire(new URL("../web/package.json", import.meta.url));
const ts = requireWeb("typescript");
const source = readFileSync(new URL("../web/src/services/workflowViewport.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function fixture(width: number, points: number, coarse: boolean, saved: string | null = null, blocked = false) {
  const listeners = new Map<string, (event?: unknown) => void>();
  const exports: Record<string, (...args: any[]) => any> = {};
  const state = { width, saved };
  runInNewContext(code, { exports, navigator: { maxTouchPoints: points }, Event: class { type: string; constructor(type: string) { this.type = type; } }, window: {
    localStorage: { getItem: () => { if (blocked) throw Error("blocked"); return state.saved; }, setItem: (_: string, value: string) => { if (blocked) throw Error("blocked"); state.saved = value; } },
    matchMedia: (query: string) => ({
      get matches() { return query === "(max-width: 560px)" ? state.width <= 560 : query === "(any-pointer: coarse)" ? coarse : state.width >= 561 && state.width <= 1400; },
      addEventListener: (_: string, callback: () => void) => listeners.set(query, callback),
      removeEventListener: () => listeners.delete(query),
    }),
    addEventListener: (name: string, callback: () => void) => listeners.set(name, callback),
    removeEventListener: (name: string) => listeners.delete(name),
    dispatchEvent: (event: { type: string }) => listeners.get(event.type)?.(event),
  } });
  return { exports, state, listeners };
}
for (const [width, points, coarse, expected] of [
  [360, 5, true, "mobile"], [560, 0, true, "mobile"], [561, 5, true, "tablet"],
  [768, 5, true, "tablet"], [1024, 5, false, "tablet"], [1366, 5, true, "tablet"],
  [1400, 1, true, "tablet"], [1401, 5, true, "desktop"], [1920, 5, true, "desktop"],
  [360, 0, false, "desktop"], [1024, 0, false, "desktop"],
] as const) {
  const { exports } = fixture(width, points, coarse);
  assert.equal(exports.workflowLayoutMode(), expected);
  assert.equal(exports.narrowTouchWorkflowViewportActive(), expected === "mobile");
  assert.equal(exports.tabletWorkflowViewportActive(), expected === "tablet");
}
for (const blocked of [false, true]) {
  const { exports, state, listeners } = fixture(1024, 5, true, null, blocked);
  let calls = 0;
  const cleanup = exports.subscribeWorkflowViewport(() => calls++);
  assert.equal(listeners.size, 6);
  exports.setWorkflowLayoutPreference("desktop");
  assert.equal(exports.workflowLayoutMode(), "desktop");
  assert.equal(calls, 1);
  state.width = 390;
  assert.equal(exports.workflowLayoutMode(), "desktop", "manual choice survives resize");
  exports.setWorkflowLayoutPreference("tablet");
  assert.equal(exports.workflowLayoutMode(), "tablet");
  exports.setWorkflowLayoutPreference("auto");
  assert.equal(exports.workflowLayoutMode(), "mobile");
  state.width = 820;
  listeners.get("resize")?.();
  assert.equal(exports.workflowLayoutMode(), "tablet", "automatic mode follows rotation");
  cleanup();
  assert.equal(listeners.size, 0);
}
assert.equal(fixture(1024, 5, true, "desktop").exports.workflowLayoutMode(), "desktop", "saved preference survives reload");
assert.equal(fixture(390, 5, true, "invalid").exports.workflowLayoutMode(), "mobile");
const sync = fixture(1024, 5, true);
sync.exports.subscribeWorkflowViewport(() => {});
sync.exports.setWorkflowLayoutPreference("desktop");
sync.state.saved = "tablet";
sync.listeners.get("storage")?.({ key: "unrelated" });
assert.equal(sync.exports.workflowLayoutMode(), "desktop");
sync.listeners.get("storage")?.({ key: "langerface.workflow-layout" });
assert.equal(sync.exports.workflowLayoutMode(), "tablet", "another tab can update the preference");
const exports: Record<string, () => unknown> = {};
runInNewContext(code, { exports });
assert.equal(exports.workflowLayoutMode(), "desktop");
console.log("PASS workflow viewport: automatic device layouts, overrides, persistence, rotation, storage failure and cleanup");

