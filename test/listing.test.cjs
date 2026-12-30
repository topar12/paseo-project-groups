const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { media } = require("../paseo-plugin.json");

test("the listing's images are in the package, and its videos have an address that sends them as video", () => {
  // The registry reads a path from GitHub, which sends a video as application/octet-stream. It refuses that.
  assert.match(media[0], /\.png$/);
  for (const entry of media) {
    if (/\.(mp4|webm)$/.test(entry)) assert.match(entry, /^https:\/\/cdn\.jsdelivr\.net\/gh\/topar12\/paseo-project-groups@v[\d.]+\//);
    else assert.ok(existsSync(path.join(__dirname, "..", entry)), entry);
  }
});
