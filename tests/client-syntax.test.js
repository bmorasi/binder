"use strict";
// The browser compiles public/js/** with Babel at load time, so a single syntax
// error anywhere blanks the whole app. Compile every client file here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Babel = require("@babel/standalone");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith(".js") ? [p] : [];
  });
}

test("every client script compiles", () => {
  const files = walk(path.join(__dirname, "..", "public", "js"));
  assert.ok(files.length > 20, "found the client files");
  const failures = [];
  for (const file of files) {
    try {
      Babel.transform(fs.readFileSync(file, "utf8"), { presets: ["react"], filename: file });
    } catch (err) {
      failures.push(`${path.relative(process.cwd(), file)}: ${String(err.message).split("\n")[0]}`);
    }
  }
  assert.deepEqual(failures, []);
});
