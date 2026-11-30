import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Exercise the same opt-in build used by HF and the local app while keeping
// the legacy camera path covered by the ordinary production suite.
export default defineConfig({
  ...base,
  testMatch: "workflow-camera-review.spec.ts",
  testIgnore: [],
  workers: 1,
  fullyParallel: false,
  webServer: {
    command: "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://127.0.0.1:4173/app/workflow",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_WORKFLOW_PHOTO_CAMERA_EXPERIMENT: "true" },
  },
});
