const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createLoader } = require("./helpers/loader.cjs");

const icons = createLoader()("client/lucide-names.ts");
// Arrays from the sandbox come from another realm; copy them before deepEqual.
const search = (...args) => [...icons.searchIcons(...args)];

test("the name list holds every Lucide icon once", () => {
  assert.equal(icons.LUCIDE_NAMES.length, 1858);
  assert.equal(new Set(icons.LUCIDE_NAMES).size, icons.LUCIDE_NAMES.length);
  assert.ok(icons.LUCIDE_NAMES.every((name) => /^[A-Z][A-Za-z0-9]*$/.test(name)));
});

test("search ignores case, spaces and dashes, and puts prefix matches first", () => {
  const names = ["CloudRain", "Rainbow", "Umbrella", "Rain"];
  assert.deepEqual(search("rain", 10, names), ["Rainbow", "Rain", "CloudRain"]);
  assert.deepEqual(search("cloud-r", 10, names), ["CloudRain"]);
  assert.deepEqual(search("Cloud R", 10, names), ["CloudRain"]);
});

test("search returns nothing for an empty query and stops at the limit", () => {
  assert.deepEqual(search("  ", 10), []);
  assert.equal(icons.searchIcons("a", 5).length, 5);
  assert.deepEqual(search("squirrel", 10), ["Squirrel"]);
});

test("every icon offered in the picker is a Lucide icon of the app's version, listed once", () => {
  const { ICONS } = createLoader()("client/decor.tsx");
  const known = new Set(icons.LUCIDE_NAMES);
  assert.deepEqual([...ICONS.filter((name) => !known.has(name))], []);
  assert.equal(new Set(ICONS).size, ICONS.length);
});

test("development icons come first in the picker", () => {
  const { ICONS } = createLoader()("client/decor.tsx");
  const firstEveryday = ICONS.indexOf("Briefcase");
  for (const name of ["GitBranch", "Bug", "Container", "Database", "Terminal", "Webhook"]) {
    const index = ICONS.indexOf(name);
    assert.ok(index >= 0 && index < firstEveryday, `${name} is listed before the everyday icons`);
  }
});
