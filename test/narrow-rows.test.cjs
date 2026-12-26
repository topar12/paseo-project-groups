const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { flattenStyle, makeHarness, textOf } = require("./helpers/loader.cjs");

/**
 * What a row gives up when the sidebar is narrow. Tests have no layout engine, so they check the
 * rules that make it: a line that wraps, a name that keeps some room, and an end without a height
 * of its own, which is out of sight once it wraps.
 */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const api = ref("project", "host-a", "api");
const web = ref("project", "host-b", "web");
const parent = ref("workspace", "host-a", "parent");
const child = ref("workspace", "host-a", "child");
const tabs = ref("workspace", "host-a", "tabs");
const at = "2026-01-01T10:00:00Z";

const workspace = (reference, title) => ({
  ref: reference, hostId: "host-a", id: reference.id, name: title, title, project: api, projectId: "api",
  projectDisplayName: "Api", status: "done", indicator: "done", indicatorLabel: null, statusEnteredAt: null,
  pinnedAt: null, labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at, parentAgent: null,
  archivingAt: null, diffStat: { additions: 128, deletions: 24 }, kind: "local",
});
const agent = (id, home, title, parentAgent = null, status = "idle") => ({
  ref: ref("agent", "host-a", id), hostId: "host-a", id, workspace: home, workspaceId: home.id, parentAgent, status,
  background: false, createdAt: at, title, provider: "codex", model: "gpt-6.3-astra", requiresAttention: false,
  attentionReason: null,
});

function mount(t, options = {}) {
  const lead = agent("lead", parent, "Parent task");
  const main = agent("main", tabs, "Tab task");
  const harness = makeHarness({
    locale: "en",
    projects: [
      { ref: api, hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null },
      { ref: web, hostId: "host-b", displayName: "Web", rootPath: "/web", iconRevision: null },
    ],
    groups: [{ id: "g1", name: "Work", projects: [api.key, web.key] }],
    workspaces: [workspace(parent, "Parent task"), workspace(child, "Child task"), workspace(tabs, "Tab task")],
    agents: [lead, agent("child", child, "Child task", lead.ref), main, agent("tab", tabs, "Helper", main.ref, "running")],
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const row = (label) => root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  /** The native element of a node, since a child can be a component. */
  const drawn = (node) => (typeof node.type === "string" ? node : drawn(node.children[0]));
  const style = (node) => flattenStyle(drawn(node).props.style);
  /** The line of a row that holds its name, and what follows the name in it. */
  const line = (label) => {
    const box = row(label).find((node) => node.type === "View" && style(node).flexWrap === "wrap" && style(node).columnGap === 6);
    const [name, ...end] = box.children.filter((node) => style(node).position !== "absolute");
    return { box, name, end, room: () => style(box).paddingRight };
  };
  const hover = (label, over = true) => act(() => (over ? row(label).props.onHoverIn() : row(label).props.onHoverOut()));
  return { root, row, drawn, style, line, hover };
}

/** Text that shows: not inside anything see-through. */
const seen = (root, text) =>
  root.findAll((node) => node.type === "Text" && textOf(node) === text).some((node) => {
    for (let up = node; up; up = up.parent) if (flattenStyle(up.props?.style).opacity === 0) return false;
    return true;
  });

for (const [mode, label, expected] of [
  ["project", "Open Parent task", ["1", "+128 −24"]],
  ["project", "Open Tab task", ["+128 −24"]],
  ["relation", "Open Parent task", ["+128 −24"]],
]) {
  test(`${label} (${mode}): the name keeps its room, and what follows shows whole or not at all`, (t) => {
    const { line, drawn, style } = mount(t, { mode });
    const { name, end } = line(label);
    assert.ok(style(name).flexBasis >= 40, "a name without a width of its own shrinks to nothing");
    assert.equal(style(name).flexGrow, 1);
    assert.equal(style(name).flexShrink, 1);
    assert.deepEqual(end.map(textOf), expected);
    for (const item of end) {
      assert.equal(style(item).overflow, "hidden");
      assert.equal(style(item).alignSelf, "stretch");
      assert.equal(style(drawn(item).children[0]).height, 0, "a height would show it on a line of its own");
      // The native apps leave out the flexBasis of a line's only flexible child: the name would lose its room.
      assert.equal(style(item).flexShrink, 1);
    }
  });
}

for (const label of ["Collapse Work", "Collapse Api", "Open Child task"]) {
  test(`${label}: the buttons take room from the name only while they show`, (t) => {
    const { line, hover } = mount(t);
    assert.equal(line(label).room(), 0);
    hover(label);
    assert.ok(line(label).room() > 20);
    hover(label, false);
    assert.equal(line(label).room(), 0);
  });
}

test("changed lines keep their place when the buttons show over them", (t) => {
  const { line, hover, style } = mount(t);
  const detail = () => line("Open Child task").end.at(-1);
  assert.equal(style(detail()).marginRight, 0);
  hover("Open Child task");
  assert.equal(style(detail()).marginRight, -line("Open Child task").room());
  assert.equal(style(detail()).opacity, 0);
});

test("the tab toggle stays in place when the buttons show, so Archive never comes up under the pointer", (t) => {
  const { line, hover, row } = mount(t);
  const label = "Open Tab task";
  assert.ok(row(label).findByProps({ accessibilityLabel: "Hide subagents in Tab task (1)" }));
  const room = line(label).room();
  assert.ok(room > 20, "the buttons' room is free before they show");
  hover(label);
  assert.equal(line(label).room(), room);
});

test("touch layouts show changed lines and the project count beside the buttons", (t) => {
  const { root, row } = mount(t, { compact: true, collapsed: [`p:${api.key}`] });
  assert.ok(seen(row("Collapse Work"), "2"));
  assert.ok(seen(row("Expand Api"), "3"));
  act(() => row("Expand Api").props.onPress());
  assert.ok(seen(root, "+128 −24"));
});

for (const mode of ["project", "status", "relation"]) {
  test(`By ${mode}: every text has a box as high as its line, since the native apps draw no more of it than fits`, (t) => {
    const { root, style } = mount(t, { mode, platform: "ios" });
    /** The nearest height set around a node, if any. */
    const heightAround = (node) => {
      for (let up = node.parent; up; up = up.parent) {
        const height = typeof up.type === "string" ? style(up).height : undefined;
        if (height !== undefined) return height;
      }
      return Infinity;
    };
    const texts = root.findAll((node) => node.type === "Text" && style(node).lineHeight);
    assert.ok(texts.some((node) => textOf(node) === "+128 −24"));
    assert.deepEqual(texts.filter((node) => heightAround(node) < style(node).lineHeight).map(textOf), []);
  });
}

test("a host name is cut before the project name", (t) => {
  const { row, style } = mount(t);
  const text = (value) => row("Collapse Api").find((node) => node.type === "Text" && textOf(node) === value);
  assert.ok(style(text("MacBook")).flexShrink >= 100 * style(text("Api")).flexShrink);
});

test("By relation: Archive sits on the title line, so the lines below it are as wide as the row", (t) => {
  const { line, row, hover } = mount(t, { mode: "relation" });
  hover("Open Child task");
  const archive = line("Open Child task").box.find((node) => node.type?.name === "ActionButton");
  assert.equal(archive.props.icon, "Archive");
  assert.equal(row("Open Child task").findAll((node) => node.type?.name === "ActionButton").length, 1);
  assert.ok(!textOf(line("Open Child task").box).includes("Api"));
});
