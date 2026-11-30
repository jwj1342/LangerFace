import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
const requireWeb = createRequire(new URL("../web/package.json", import.meta.url));
const ts = requireWeb("typescript");
const source = readFileSync(new URL("../web/src/services/workflowViewport.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
function fixture(userAgent: string, points = 0, platform = "", hints?: {platform?: string; mobile?: boolean}, screen = {width:390,height:844}) {
  const listeners = new Map<string, () => void>();
  const exports: Record<string, (...args: any[]) => any> = {};
  const state = { innerWidth: 390, orientation: undefined as number | undefined, screen };
  const mediaListeners = new Set<() => void>();
  const orientationListeners = new Set<() => void>();
  const physicalOrientation = { type: "", addEventListener: (_: string, callback: () => void) => orientationListeners.add(callback),
    removeEventListener: (_: string, callback: () => void) => orientationListeners.delete(callback) };
  runInNewContext(code, { exports, navigator: { userAgent, platform, maxTouchPoints: points, userAgentData:hints }, window: {
    get innerWidth() { return state.innerWidth; }, get orientation() { return state.orientation; }, screen: { ...screen,
      get width() { return screen.width; }, get height() { return screen.height; }, orientation: physicalOrientation },
    localStorage: { getItem: () => { throw Error("storage must not be used"); } },
    matchMedia: (query: string) => ({ matches: query.includes("coarse") ? points > 0
      : query.includes("min-width") ? state.innerWidth >= 561 && state.innerWidth <= 1400
        : state.innerWidth <= 560,
      addEventListener: (_: string, callback: () => void) => mediaListeners.add(callback),
      removeEventListener: (_: string, callback: () => void) => mediaListeners.delete(callback) }),
    addEventListener: (name: string, callback: () => void) => listeners.set(name, callback),
    removeEventListener: (name: string) => listeners.delete(name),
  } });
  return { exports, listeners, state, physicalOrientation, mediaListeners, orientationListeners };
}
for (const [ua, points, platform, expected] of [
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile",5,"iPhone","mobile"],
  ["Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)",5,"iPad","tablet"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605",5,"MacIntel","tablet"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605",0,"MacIntel","desktop"],
  ["Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130 Mobile Safari/537",5,"Linux armv8l","mobile"],
  ["Mozilla/5.0 (Linux; Android 14; SM-X910) Chrome/130 Safari/537",5,"Linux armv8l","tablet"],
  ["Mozilla/5.0 (Linux; Android 14; K) wv Mobile Safari/537",5,"Linux armv8l","mobile"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)",10,"Win32","desktop"],
  ["Mozilla/5.0 (X11; CrOS x86_64)",10,"Linux x86_64","desktop"],
  ["Mozilla/5.0 (X11; Linux x86_64)",0,"Linux x86_64","desktop"],
  ["Mozilla/5.0 (Linux; U; Android 11; KFMAWI) Silk/80",5,"","tablet"],
] as const) {
  const {exports:api,listeners,state}=fixture(ua,points,platform);
  let changes=0;const cleanup=api.subscribeWorkflowViewport(()=>changes++);
  for (const width of [360,560,820,1400,1920]) {
    state.innerWidth=width;listeners.get("resize")?.();
    assert.equal(api.workflowLayoutMode(),expected,ua);
    assert.equal(api.narrowTouchWorkflowViewportActive(),expected==="mobile");
    assert.equal(api.tabletWorkflowViewportActive(),expected==="tablet");
  }
  assert.equal(changes,5);cleanup();assert.equal(listeners.size,0);
}
assert.equal(fixture("",5,"",{platform:"Android",mobile:true}).exports.workflowLayoutMode(),"mobile");
assert.equal(fixture("",5,"",{platform:"Android",mobile:false}).exports.workflowLayoutMode(),"tablet");
assert.equal(fixture("",10,"",{platform:"Windows",mobile:false}).exports.workflowLayoutMode(),"desktop");
assert.equal(fixture("",0,"",{platform:"macOS",mobile:false}).exports.workflowLayoutMode(),"desktop");
assert.equal(fixture("",10,"Win32").exports.workflowLayoutMode(),"desktop");
assert.equal(fixture("",5,"iPad").exports.workflowLayoutMode(),"tablet");
assert.equal(fixture("",10,"",{platform:"Chrome OS",mobile:false}).exports.workflowLayoutMode(),"desktop");
const unknown=fixture("Unknown",5);
for (const [width,expected] of [[560,"mobile"],[561,"tablet"],[1400,"tablet"],[1401,"desktop"]] as const) {
  unknown.state.innerWidth=width;
  assert.equal(unknown.exports.workflowLayoutMode(),expected,"unknown devices retain the touch/viewport fallback");
}
assert.equal(fixture("Unknown",0).exports.workflowLayoutMode(),"desktop");
const exports:Record<string,()=>unknown>={};runInNewContext(code,{exports});assert.equal(exports.workflowLayoutMode(),"desktop");
const orientationFixture=fixture("iPhone",5,"iPhone");
assert.equal(orientationFixture.exports.phoneLandscapeActive(),false);
orientationFixture.state.screen.width=844;orientationFixture.state.screen.height=390;
assert.equal(orientationFixture.exports.phoneLandscapeActive(),true);
orientationFixture.state.screen.width=390;orientationFixture.state.screen.height=844;
orientationFixture.state.innerWidth=844;
assert.equal(orientationFixture.exports.phoneLandscapeActive(),false,"viewport resizing is not physical rotation");
orientationFixture.physicalOrientation.type="landscape-primary";
assert.equal(orientationFixture.exports.phoneLandscapeActive(),true,"Screen Orientation takes priority over fixed screen dimensions");
orientationFixture.physicalOrientation.type="portrait-primary";
orientationFixture.state.orientation=90;
assert.equal(orientationFixture.exports.phoneLandscapeActive(),false,"shortened portrait viewport must not trigger the guard");
orientationFixture.physicalOrientation.type="";
for (const angle of [90,-90,0,180]) {
  orientationFixture.state.orientation=angle;
  assert.equal(orientationFixture.exports.phoneLandscapeActive(),Math.abs(angle)===90,"Safari physical orientation");
}
let notifications=0;
const dispose=orientationFixture.exports.subscribeWorkflowViewport(()=>notifications++);
orientationFixture.listeners.get("orientationchange")?.();
for (const callback of orientationFixture.orientationListeners) callback();
for (const callback of orientationFixture.mediaListeners) callback();
assert.equal(notifications,3);
dispose();
assert.equal(orientationFixture.listeners.size,0);
assert.equal(orientationFixture.orientationListeners.size,0);
assert.equal(orientationFixture.mediaListeners.size,0);
console.log("PASS device UI: phone/tablet/desktop identities, iPad desktop UA, WebView, touch laptop, hints, rotation and SSR");
