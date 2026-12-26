const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, hoverRows, makeHarness, ref } = require("./helpers/loader.cjs");

const model = createLoader()("client/model.ts");

const keys = ["g:work", "u", "p:host/app", "p:host/app-api"];

test("collapse all folds every group, section, project and sub-project", () => {
  assert.deepEqual([...model.foldAllKeys([], keys)], keys);
});

test("collapse all keeps folds that are already there, once each", () => {
  assert.deepEqual([...model.foldAllKeys(["p:host/app", "p:other/gone"], keys)], [
    "p:host/app",
    "p:other/gone",
    "g:work",
    "u",
    "p:host/app-api",
  ]);
});

test("expand all once everything shown is folded", () => {
  assert.deepEqual([...model.foldAllKeys(keys, keys)], []);
});

test("expand all keeps the folds of projects not shown right now", () => {
  // A project on a host that is offline is not shown, so it must come back folded.
  assert.deepEqual([...model.foldAllKeys([...keys, "p:other/gone"], keys)], ["p:other/gone"]);
});

test("a fold that could not be saved says so, and the row opens again", async (t) => {
  const message = "Couldn't save which rows are collapsed. Try again.";
  const project = { ref: ref("project", "host-a", "api"), hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null };
  const mount = (options) => {
    const harness = makeHarness({
      locale: "en", projects: [project], groups: [{ id: "g1", name: "Work", projects: [] }], ...options,
    });
    const { root } = harness.mount();
    t.after(() => harness.unmount());
    const button = (accessibilityLabel) => {
      hoverRows(root);
      return root.findByProps({ accessibilityRole: "button", accessibilityLabel });
    };
    const press = (label) => {
      const target = button(label);
      return act(async () => target.props.onPress());
    };
    return { harness, button, press };
  };

  // One row, Collapse all and Expand all.
  const failing = mount({ layoutSaves: false });
  await failing.press("Collapse Work");
  assert.deepEqual(failing.harness.toastErrors, [message]);
  assert.ok(failing.button("Collapse Work"));
  await failing.press("Collapse all");
  assert.deepEqual(failing.harness.toastErrors, [message, message]);
  const folded = mount({ layoutSaves: false, collapsed: ["g:g1", "u"] });
  await folded.press("Expand all");
  assert.deepEqual(folded.harness.toastErrors, [message]);

  const saved = mount({});
  await saved.press("Collapse Work");
  assert.deepEqual(saved.harness.toastErrors, []);

  // Folds that cannot be read are all open. Only folding a row is a save that fails.
  const unreadable = mount({ layoutReadable: false });
  await unreadable.press("Actions for Api");
  await unreadable.press("Work");
  assert.equal(unreadable.harness.savedGroups.length, 1, "the project moved");
  assert.deepEqual(unreadable.harness.toastErrors, []);
  await unreadable.press("Collapse Work");
  assert.deepEqual(unreadable.harness.toastErrors, [message]);
});
