const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { fills, hoverRows, makeHarness, theme } = require("./helpers/loader.cjs");

const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const projects = [{ ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null }];
const groups = [
  { id: "g1", name: "Work", projects: [alpha.key] },
  { id: "empty", name: "Empty", projects: [] },
];

function mountSidebar(t, options = {}) {
  const harness = makeHarness({ locale: "en", projects, groups, ...options });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const pressable = (label) =>
    renderer.root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  const press = (label) =>
    act(async () => {
      pressable(label).props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const icons = (suffix) =>
    renderer.root
      .findAll((node) => node.type?.name === "ActionButton" && node.props.label.endsWith(suffix))
      .map((node) => node.props.icon);
  const dialog = () => renderer.root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange)[0];
  return { renderer, pressable, press, icons, dialog };
}

test("with a mouse, only the hovered button gets a background and a stronger icon", async (t) => {
  const { renderer, pressable } = mountSidebar(t);
  hoverRows(renderer.root);
  const button = () => pressable("New workspace in Work");
  const look = () => ({
    background: button().props.style({ pressed: false }).backgroundColor,
    icon: button().findByProps({ name: "Plus" }).props.color,
  });
  assert.deepEqual(look(), { background: undefined, icon: theme.colors.foregroundMuted });
  await act(async () => button().props.onHoverIn());
  assert.deepEqual(look(), { background: fills.open, icon: theme.colors.foreground });
  assert.equal(pressable("Actions for Work").props.style({ pressed: false }).backgroundColor, undefined);
  await act(async () => button().props.onHoverOut());
  assert.deepEqual(look(), { background: undefined, icon: theme.colors.foregroundMuted });
});

test("group and project rows have only + and ⋯, larger where they are pressed with a finger", (t) => {
  const mouse = mountSidebar(t);
  hoverRows(mouse.renderer.root);
  const { icons, pressable } = mountSidebar(t, { compact: true });
  for (const name of [" Work", " Empty", " Alpha"]) {
    assert.deepEqual(icons(name), ["Plus", "Ellipsis"]);
    assert.deepEqual(mouse.icons(name), ["Plus", "Ellipsis"]);
  }
  const style = pressable("Actions for Work").props.style;
  const small = mouse.pressable("Actions for Work").props.style({ pressed: false });
  assert.ok(style({ pressed: false }).paddingVertical > small.paddingVertical);
  // WCAG 2.2 asks for 24 points between the middles of buttons that are smaller than that. The gap is 2.
  assert.ok(13 + 2 * small.paddingHorizontal + 2 >= 24);
  assert.equal(style({ pressed: false }).backgroundColor, undefined);
  assert.equal(style({ pressed: true }).backgroundColor, fills.open);
});

test("a group's ⋯ menu offers rename, icon and color, order and delete", async (t) => {
  const { renderer, press, dialog } = mountSidebar(t, { compact: true });
  await press("Actions for Work");
  assert.equal(dialog().props.title, "Work");
  assert.deepEqual(
    dialog().findAll((node) => node.type === "Pressable").map((node) => node.props.accessibilityLabel),
    ["Rename", "Change icon and color", "Move up", "Move down", "Delete group"],
  );

  await press("Rename");
  assert.equal(dialog(), undefined);
  assert.equal(renderer.root.findByProps({ placeholder: "Group name" }).props.defaultValue, "Work");
});

test("a project's ⋯ menu lists its own actions before the groups, and Remove project last", async (t) => {
  const { press, dialog } = mountSidebar(t, { compact: true });
  await press("Actions for Alpha");
  assert.deepEqual(
    dialog().findAll((node) => node.type === "Pressable").map((node) => node.props.accessibilityLabel),
    [
      "New workspace", "Rename", "Change icon and color", "Project settings", "Copy path",
      "Work", "Empty", "Ungrouped",
      "Remove project",
    ],
  );
});

test("Delete group in the ⋯ menu asks first when the group holds projects", async (t) => {
  const { press, dialog } = mountSidebar(t, { compact: true });
  await press("Actions for Work");
  await press("Delete group");
  assert.equal(dialog().props.title, "Delete group “Work”?");
});

test("Change icon and color in the ⋯ menu opens the group's icon and color dialog", async (t) => {
  const { renderer, press } = mountSidebar(t, { compact: true });
  await press("Actions for Work");
  await press("Change icon and color");
  assert.ok(
    renderer.root.findAll((node) => node.type === "TextInput" && node.props.accessibilityLabel === "Search icons").length,
  );
});
