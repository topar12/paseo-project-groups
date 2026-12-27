const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness, ref } = require("./helpers/loader.cjs");

const project = ref("project", "host-a", "api");
const VIEWS = ["By project", "By relation", "By status"];

/** The sidebar with one group. `appearance` can be changed by a test, followed by `harness.rerender()`. */
function mount(t, appearance, mode = "project", compact = false) {
  const harness = makeHarness({
    locale: "en",
    mode,
    compact,
    appearance,
    projects: [{ ref: project, hostId: "host-a", displayName: "api", rootPath: "/api", iconRevision: null }],
    groups: [{ id: "g1", name: "Work", projects: [project.key] }],
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const find = (label) => root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  return {
    harness,
    find,
    press: (label) => act(() => find(label)[0].props.onPress()),
    shown: () => VIEWS.filter((label) => find(label).length),
    selected: () => VIEWS.find((label) => find(label)[0]?.props.accessibilityState.selected),
  };
}

test("the switch offers only the views that are turned on, and all of them at first", (t) => {
  assert.deepEqual(mount(t, {}).shown(), VIEWS);
  assert.deepEqual(mount(t, { showRelationView: false }).shown(), ["By project", "By status"]);
  assert.deepEqual(mount(t, { showStatusView: false }).shown(), ["By project", "By relation"]);
});

test("with By project alone there is no switch, and the buttons beside it stay", (t) => {
  const { find, shown } = mount(t, { showRelationView: false, showStatusView: false });
  assert.deepEqual(shown(), []);
  for (const label of ["New group", "Collapse all", "Display preferences", "Collapse Work"]) {
    assert.equal(find(label).length, 1, label);
  }
});

test("turning off the open view shows By project, and turning it on again brings it back", (t) => {
  const appearance = {};
  const { harness, find, selected } = mount(t, appearance, "status");
  assert.equal(selected(), "By status");
  assert.equal(find("Collapse Work").length, 0);
  appearance.showStatusView = false;
  act(() => harness.rerender());
  assert.equal(selected(), "By project");
  assert.equal(find("Collapse Work").length, 1);
  appearance.showStatusView = true;
  act(() => harness.rerender());
  assert.equal(selected(), "By status");
});

test("choosing By project while the last view is off is remembered", (t) => {
  const appearance = { showStatusView: false };
  const { harness, press, selected } = mount(t, appearance, "status");
  press("By project");
  appearance.showStatusView = true;
  act(() => harness.rerender());
  assert.equal(selected(), "By project");
});

test("the display menu turns each of the two views on and off", async (t) => {
  for (const [label, key] of [["By relation", "showRelationView"], ["By status", "showStatusView"]]) {
    // The narrow layout opens the menu as a sheet, which needs no measured position.
    const { harness, find, press } = mount(t, {}, "project", true);
    press("Display preferences");
    press("Show");
    const item = () => find(label).find((node) => node.props.accessibilityRole === "checkbox");
    assert.equal(item().props["aria-checked"], true, label);
    await act(async () => item().props.onPress());
    assert.equal(item().props["aria-checked"], false, label);
    assert.equal(harness.savedAppearances.at(-1)[key], false, label);
    assert.equal(find("By project").filter((node) => node.props.accessibilityRole === "checkbox").length, 0);
  }
});
