const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness, ref, textOf } = require("./helpers/loader.cjs");

const project = ref("project", "host-a", "p1");
const at = "2026-01-01T10:00:00Z";
const workspace = (id, title, status) => ({
  ref: ref("workspace", "host-a", id), hostId: "host-a", id, name: title, title, project, projectId: "p1",
  projectDisplayName: "Api", status, indicator: status, indicatorLabel: null, statusEnteredAt: null, pinnedAt: null,
  labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at, parentAgent: null, archivingAt: null,
  diffStat: null, kind: "local",
});

test("marking a workspace read or unread reports what happened, not what the menu row is called", async (t) => {
  const calls = [];
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: project, hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null }],
    workspaces: [workspace("new", "New result", "attention"), workspace("old", "Old result", "done")],
    rpc: { "workspace.mark": async ({ workspaceId, read }) => { calls.push([workspaceId, read]); return { done: true }; } },
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const press = (label) => act(async () => {
    root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label).props.onPress();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const [title, row] of [["New result", "Mark as read"], ["Old result", "Mark as unread"]]) {
    act(() => root.findByProps({ accessibilityLabel: `Open ${title}` }).props.onHoverIn());
    await press(`Actions for ${title}`);
    await press(row);
  }
  assert.deepEqual(calls, [["new", true], ["old", false]]);
  assert.deepEqual(harness.toasts, ["Marked as read.", "Marked as unread."]);
});

test("the hints for no groups and for an empty group do not count on a project to drag", (t) => {
  const shown = (groups) => {
    const harness = makeHarness({ locale: "en", projects: [], workspaces: [], groups });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    return textOf(renderer.toJSON());
  };
  assert.match(shown([]), /drag projects into it, or add a folder with its \+ button\./);
  assert.match(shown([{ id: "g1", name: "Work", projects: [] }]), /Drag projects here, or add a folder with \+/);
});
