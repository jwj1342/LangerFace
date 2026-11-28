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
const { exports: api, state, listeners } = fixture(1024, 5, true, "desktop");
assert.equal(api.workflowLayoutMode(), "tablet", "obsolete saved choices cannot override detection");
let changes = 0;
const cleanup = api.subscribeWorkflowViewport(() => changes++);
assert.equal(listeners.size, 4);
for (const [width, expected] of [[390, "mobile"], [1180, "tablet"], [1920, "desktop"], [820, "tablet"]] as const) {
  state.width = width;
  listeners.get("resize")?.();
  assert.equal(api.workflowLayoutMode(), expected, "automatic layout follows viewport changes");
}
assert.equal(changes, 4);
cleanup();
assert.equal(listeners.size, 0);
assert.equal(fixture(390, 5, true, "tablet").exports.workflowLayoutMode(), "mobile");
assert.equal(fixture(1024, 0, false, "tablet").exports.workflowLayoutMode(), "desktop");
assert.equal(fixture(820, 5, true, null, true).exports.workflowLayoutMode(), "tablet", "storage is not needed");
const exports: Record<string, () => unknown> = {};
runInNewContext(code, { exports });
assert.equal(exports.workflowLayoutMode(), "desktop");
console.log("PASS workflow viewport: automatic layouts, ignored obsolete preferences, rotation, cleanup and server safety");
