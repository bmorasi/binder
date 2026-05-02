#!/usr/bin/env node

// Deprecated shim: keep this command path working while routing all behavior
// through the single maintained pipeline in scripts/sync-catalog-dev.js.
const { spawn } = require("child_process");
const path = require("path");

const targetScript = path.join(__dirname, "sync-catalog-dev.js");
const forwardedArgs = process.argv.slice(2);

console.warn("[deprecated] scripts/fetch-catalog-dev.js now forwards to scripts/sync-catalog-dev.js");

const child = spawn(process.execPath, [targetScript, ...forwardedArgs], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(typeof code === "number" ? code : 1);
});

child.on("error", (err) => {
  console.error("Failed to launch sync-catalog-dev.js:", err.message || err);
  process.exit(1);
});
