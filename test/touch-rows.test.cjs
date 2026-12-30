const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, makeHarness, theme } = require("./helpers/loader.cjs");

/** Rows and buttons are larger where they are pressed with a finger: 44, the height of Paseo's own rows there. */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const api = ref("project", "host-a", "api");
const home = ref("workspace", "host-a", "home");
const other = ref("workspace", "host-a", "other");
const at = "2026-01-01T10:00:00Z";

const workspace = (reference, title) => ({
  ref: reference, hostId: "host-a", id: reference.id, name: title, title, project: api, projectId: "api",
  projectDisplayName: "Api", status: "done", indicator: "attention", indicatorLabel: null, statusEnteredAt: null,
  pinnedAt: null, labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at, parentAgent: null,
  archivingAt: null, diffStat: null, kind: "local",
});
const agent = (id, title, place = home, parentAgent = null, status = "idle") => ({
  ref: ref("agent", "host-a", id), hostId: "host-a", id, workspace: place, workspaceId: place.id, parentAgent, status,
  background: false, createdAt: at, title, provider: "codex", model: "gpt-6.3-astra", requiresAttention: false,
  attentionReason: null,
});

const MOUSE = { platform: "web", compact: false };
const FINGER = [
  ["a narrow layout", { platform: "web", compact: true }],
  ["a tablet", { platform: "ios", compact: false }],
];

function mount(t, options) {
  const lead = agent("lead", "Home task");
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: api, hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null }],
    groups: [{ id: "g1", name: "Work", projects: [api.key] }],
    workspaces: [workspace(home, "Home task"), workspace(other, "Other task")],
    agents: [lead, agent("solo", "Other task", other), agent("helper", "Helper", home, lead.ref, "running")],
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  const style = (node) => {
    const { style: given } = node.props;
    return flattenStyle(typeof given === "function" ? given({ pressed: false }) : given);
  };
  /** The height of the row a button is, or is in. */
  const height = (label) => {
    let node = button(label);
    while (style(node).minHeight === undefined) node = node.parent;
    return style(node).minHeight;
  };
  const press = (label) => act(async () => {
    button(label).props.onPress();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { root, button, style, height, press };
}

for (const [mode, labels] of [
  ["project", ["Collapse Work", "Collapse Api", "Open Home task", "Open Other task"]],
  ["status", ["Collapse Ready to review", "Collapse Api", "Open Home task", "Open Other task"]],
  ["relation", ["Open Home task", "Open Other task"]],
]) {
  for (const [name, layout] of FINGER) {
    test(`By ${mode}: every row is as high as Paseo's own on ${name}`, (t) => {
      const { height } = mount(t, { mode, ...layout });
      assert.deepEqual(labels.map(height), labels.map(() => 44));
      // Under its workspace, an agent's row is a little lower. By relation gives it a row of its own.
      if (mode === "relation") assert.equal(height("Open Helper, Working"), 44);
      else assert.equal(height("Open Helper"), 36);
    });
  }
}

test("with a mouse, rows keep the height of the Row spacing setting", (t) => {
  for (const [density, row] of [["compact", 24], ["comfortable", 28], ["spacious", 34]]) {
    const { height } = mount(t, { ...MOUSE, appearance: { density } });
    assert.equal(height("Collapse Work"), row + 2);
    assert.equal(height("Collapse Api"), row);
    assert.equal(height("Open Helper"), row);
  }
});

test("Row spacing still changes the rows of a touch layout", (t) => {
  const heights = ["compact", "comfortable", "spacious"].map((density) =>
    mount(t, { platform: "ios", compact: true, appearance: { density } }).height("Open Other task"));
  assert.deepEqual(heights, [36, 44, 50]);
});

test("a finger gets larger buttons in a row, and the name loses no room to them", (t) => {
  /** A button with what `hitSlop` adds to it. */
  const size = ({ button, style }, label, icon = 13) => {
    const { paddingHorizontal, paddingVertical } = style(button(label));
    const slop = 2 * button(label).props.hitSlop;
    return [icon + 2 * paddingHorizontal + slop, icon + 2 * paddingVertical + slop];
  };
  const touch = mount(t, { platform: "ios", compact: true });
  for (const label of ["Actions for Work", "Actions for Api", "Actions for Other task"]) {
    const [width, height] = size(touch, label);
    assert.ok(width >= 36 && height >= 40, `${label} is ${width} by ${height}`);
  }
  // The buttons reach into the padding at the row's end, but not out of the row.
  let box = touch.button("Actions for Other task").parent;
  while (touch.style(box).position !== "absolute") box = box.parent;
  const { right } = touch.style(box);
  assert.ok(right < 0 && -right <= touch.style(touch.button("Open Other task")).paddingRight);
});

test("the toolbar's buttons are larger for a finger", (t) => {
  const labels = ["New group", "Collapse all", "Display preferences"];
  const paddings = (options) => {
    const { button, style } = mount(t, options);
    return labels.map((label) => style(button(label)).paddingHorizontal);
  };
  assert.deepEqual(paddings(MOUSE), [6, 6, 6]);
  for (const [, layout] of FINGER) assert.deepEqual(paddings(layout), [11, 11, 11]);
});

test("dialog rows are larger in the apps for phones and tablets than in a browser with a mouse", async (t) => {
  for (const [options, expected] of [[{ platform: "ios", compact: true }, 44], [MOUSE, 36]]) {
    const { root, press, style } = mount(t, options);
    if (options === MOUSE) act(() => root.findByProps({ accessibilityLabel: "Collapse Api" }).props.onHoverIn());
    await press("Actions for Api");
    const rows = root.findAll((node) => node.type?.name === "MenuRow").map((node) => node.findByType("Pressable"));
    assert.ok(rows.length > 4);
    assert.deepEqual(rows.map((row) => style(row).minHeight), rows.map(() => expected));
  }
});

test("the preview in the settings shows the rows of this device", (t) => {
  for (const [layout, row, tabRow] of [[{ platform: "ios", compact: true }, 44, 36], [MOUSE, 28, 28]]) {
    const { AppearanceSettings } = createLoader({ "react-native": { Platform: { OS: layout.platform } } })("client/settings-screen.tsx");
    let renderer;
    act(() => { renderer = create(React.createElement(AppearanceSettings, { theme, layout })); });
    t.after(() => act(() => renderer.unmount()));
    const preview = () => renderer.root.findByProps({ title: "Preview" });
    const heights = () => preview().findAll((node) => node.type === "View")
      .map((node) => flattenStyle(node.props.style)).filter((style) => style.paddingRight === 8)
      .map((style) => style.height ?? style.minHeight);
    // The project, the open workspace, the other one and the folded project.
    assert.ok(heights().filter((height) => height === row).length >= 3, String(heights()));

    // After the group and the project: the workspace with its subagents, and the one its line goes to.
    const [first, one, two, last] = heights().slice(2, 6);
    assert.deepEqual([first, one, two, last], [row, tabRow, tabRow, row]);
    // The line between the two workspaces ends at the middle of the second one.
    const node = flattenStyle(preview().findByProps({ testID: "rail-child-node" }).props.style);
    assert.equal(node.top + node.height / 2, first + one + two + last / 2);
  }
});
