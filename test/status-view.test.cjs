const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, hoverRows, makeHarness, ref } = require("./helpers/loader.cjs");

const project = (id, displayName) => ({
  ref: ref("project", "host-a", id), hostId: "host-a", displayName, rootPath: `/${id}`, iconRevision: null,
});
const [api, web, docs] = [project("api", "Api"), project("web", "Web"), project("docs", "Docs")];
const workspace = (name, owner, indicator, extra = {}) => ({
  ref: ref("workspace", "host-a", name), hostId: "host-a", id: name, name, title: name,
  project: owner?.ref ?? null, projectDisplayName: owner?.displayName ?? null,
  status: indicator, indicator, indicatorLabel: null, statusEnteredAt: null, pinnedAt: null, labels: [],
  background: false, branch: null, createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, parentAgent: null,
  archivingAt: null, diffStat: null, ...extra,
});

function mount(t, workspaces, options = {}) {
  const harness = makeHarness({ locale: "en", mode: "status", projects: [api, web, docs], workspaces, ...options });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => {
    hoverRows(renderer.root);
    return renderer.root.findByProps({ accessibilityLabel: label, accessibilityRole: "button" });
  };
  return {
    harness,
    renderer,
    button,
    async press(label) {
      const target = button(label);
      act(() => target.props.onPress());
      await act(() => new Promise(setImmediate));
    },
    /** Section, project and workspace rows in screen order. An open row is "-", a folded one "+". */
    rows: () => renderer.root
      .findAll((node) => node.type === "Pressable" && /^(Collapse|Expand|Open) (?!all$)/.test(node.props.accessibilityLabel ?? ""))
      .map((node) => node.props.accessibilityLabel.replace("Collapse ", "- ").replace("Expand ", "+ ").replace("Open ", "")),
  };
}

test("each project shows once, whole, under its most urgent workspace", (t) => {
  const { rows } = mount(t, [
    workspace("idle", api, "done"),
    workspace("asks", api, "needs_input"),
    workspace("runs", web, "running"),
    workspace("unread", web, "attention"),
    workspace("loose", null, "waiting"),
  ]);
  assert.deepEqual(rows(), [
    "- Needs input", "- Api", "asks", "idle",
    "- Ready to review", "- Web", "runs", "unread",
    "- Waiting", "loose",
  ]);
});

test("inside a section the latest change comes first, and an unknown status counts as done", (t) => {
  const at = (day) => ({ statusEnteredAt: `2026-01-0${day}T10:00:00Z` });
  const { rows } = mount(t, [
    workspace("old", api, "attention", at(1)),
    // Newer, but not what puts Api in this section.
    workspace("idle", api, "done", at(4)),
    workspace("new", web, "attention", at(2)),
    workspace("never", docs, "done"),
    workspace("from-the-future", null, "brand-new", at(3)),
  ]);
  assert.deepEqual(rows(), [
    "- Ready to review", "- Web", "new", "- Api", "idle", "old",
    "- Done", "from-the-future", "- Docs", "never",
  ]);
});

test("a sub-project moves its parent's row, and only listed sub-projects show", (t) => {
  const { rows } = mount(t, [workspace("asks", web, "needs_input"), workspace("idle", api, "done")], {
    parents: { [web.ref.key]: api.ref.key, [docs.ref.key]: api.ref.key },
  });
  assert.deepEqual(rows(), ["- Needs input", "- Api", "idle", "- Web", "asks"]);
});

test("pinned workspaces stay on top, and projects with nothing else to show are left out", (t) => {
  const { rows } = mount(t, [
    workspace("pin", api, "running", { pinnedAt: "2026-01-01T10:00:00Z" }),
    workspace("helper", web, "running", { background: true }),
    workspace("free", docs, "running"),
  ]);
  assert.deepEqual(rows(), ["pin", "- Working", "- Docs", "free"]);
});

test("sections fold on their own, and Collapse all folds only what is on screen", async (t) => {
  // Web holds only an empty sub-project, so By project can fold it but By status does not show it.
  const { harness, rows, press } = mount(t, [workspace("a", api, "running")], {
    parents: { [docs.ref.key]: web.ref.key }, collapsed: ["g:kept"],
  });
  await press("Collapse Working");
  assert.deepEqual(rows(), ["+ Working"]);
  assert.deepEqual([...harness.savedLayouts.at(-1)], ["g:kept", "s:running"]);
  await press("Collapse all");
  assert.deepEqual([...harness.savedLayouts.at(-1)].sort(), ["g:kept", `p:${api.ref.key}`, "s:running"].sort());
  await press("Expand all");
  assert.deepEqual(rows(), ["- Working", "- Api", "a"]);
  assert.deepEqual([...harness.savedLayouts.at(-1)], ["g:kept"]);
});

test("Expand all opens sections that are empty right now and leaves projects of other views folded", async (t) => {
  const { harness, press } = mount(t, [workspace("a", api, "running")], {
    parents: { [docs.ref.key]: web.ref.key },
    collapsed: ["s:done", `p:${web.ref.key}`, "s:running", `p:${api.ref.key}`],
  });
  await press("Expand all");
  assert.deepEqual([...harness.savedLayouts.at(-1)], [`p:${web.ref.key}`]);
});

test("a status change waits until the row being renamed or dragged is let go", async (t) => {
  const renames = [];
  const workspaces = [workspace("a", api, "running"), workspace("b", web, "attention")];
  const { harness, renderer, button, rows, press } = mount(t, workspaces, {
    collapsed: ["s:failed"],
    rpc: { "project.rename": async (input) => { renames.push(input.name); return { done: true }; } },
  });
  const setStatus = (indicator) => act(() => { workspaces[0].indicator = indicator; harness.rerender(); });
  const nameField = () => renderer.root.findAll((node) => node.type === "TextInput");
  const working = ["- Ready to review", "- Web", "b", "- Working", "- Api", "a"];
  const failed = ["- Failed", "- Api", "a", "- Ready to review", "- Web", "b"];

  // The change arrives while the menu is open, and would hide the row in a folded section.
  await press("Actions for Api");
  setStatus("failed");
  await press("Rename");
  act(() => nameField()[0].props.onChangeText("Backend"));
  act(() => harness.rerender());
  assert.deepEqual(rows().filter((row) => row !== "- Api"), working.filter((row) => row !== "- Api"));
  await act(async () => nameField()[0].props.onSubmitEditing());
  assert.deepEqual(renames, ["Backend"]);
  assert.deepEqual(rows(), ["+ Failed", "- Ready to review", "- Web", "b"]);
  await press("Expand Failed");
  assert.deepEqual(rows(), failed);

  const surface = harness.dragSurface();
  act(() => {
    surface.onStartShouldSetPanResponderCapture();
    button("Open a").parent.props.onStartShouldSetResponderCapture();
    surface.onMoveShouldSetPanResponderCapture(null, { dx: 0, dy: 10 });
    surface.onPanResponderGrant(null, { moveY: 0 });
  });
  setStatus("running");
  assert.deepEqual(rows(), failed);
  act(() => surface.onPanResponderTerminate());
  assert.deepEqual(rows(), working);
});

test("a rename whose row is gone does not hold the sections", async (t) => {
  const projects = [api, web];
  const workspaces = [workspace("a", api, "running"), workspace("b", web, "done")];
  for (const leave of [
    ({ press }) => press("Collapse all"),
    ({ harness }) => {
      projects.shift();
      act(() => harness.rerender());
      projects.unshift(api);
      act(() => harness.rerender());
    },
  ]) {
    const sidebar = mount(t, workspaces, { projects });
    await sidebar.press("Actions for Api");
    await sidebar.press("Rename");
    await leave(sidebar);
    workspaces[1].indicator = "needs_input";
    act(() => sidebar.harness.rerender());
    assert.match(sidebar.rows()[0], /Needs input$/);
    workspaces[1].indicator = "done";
  }
});

test("Rename does not hold the sections when the sub-project left while its menu was open", async (t) => {
  const workspaces = [workspace("a", api, "running"), workspace("sub", web, "running"), workspace("d", docs, "done")];
  const { harness, rows, press } = mount(t, workspaces, { parents: { [web.ref.key]: api.ref.key } });
  await press("Actions for Web");
  workspaces[1].pinnedAt = "2026-01-02T10:00:00Z";
  act(() => harness.rerender());
  await press("Rename");
  workspaces[2].indicator = "needs_input";
  act(() => harness.rerender());
  assert.deepEqual(rows().slice(0, 3), ["sub", "- Needs input", "- Docs"]);
});

test("moving a project in By status leaves the folds of By project alone", async (t) => {
  const { harness, rows, press } = mount(t, [workspace("a", api, "running"), workspace("b", web, "running")], {
    parents: { [web.ref.key]: api.ref.key }, collapsed: ["u"],
  });
  await press("Actions for Web");
  await press("Back to top level");
  assert.deepEqual(rows(), ["- Working", "- Api", "a", "- Web", "b"]);
  assert.deepEqual(harness.layout().collapsed, ["u"]);
});

test("the view can be switched while its settings cannot be read", async (t) => {
  const { rows, press } = mount(t, [workspace("a", api, "running")], { mode: "project", layoutReadable: false });
  await press("By status");
  assert.deepEqual(rows(), ["- Working", "- Api", "a"]);
});

test("a folded project's badge matches its section", (t) => {
  const workspaces = [workspace("runs", api, "running"), workspace("unread", api, "attention")];
  const badge = (mode) => mount(t, workspaces, { mode, collapsed: [`p:${api.ref.key}`] }).button("Expand Api")
    .findAllByProps({ accessibilityRole: "text" }).map((node) => node.props.accessibilityLabel);
  assert.deepEqual([...new Set(badge("status"))], ["Ready to review"]);
  assert.deepEqual([...new Set(badge("project"))], ["Working"]);
});

test("projects cannot be dragged between sections, and workspaces keep their manual order", (t) => {
  const drag = (mode, label) => {
    const { onLongPress, accessibilityHint } = mount(t, [workspace("a", api, "running")], { mode, collapsed: [] })
      .button(label).props;
    return [typeof onLongPress, typeof accessibilityHint];
  };
  assert.deepEqual(drag("project", "Collapse Api"), ["function", "string"]);
  assert.deepEqual(drag("status", "Collapse Api"), ["undefined", "undefined"]);
  assert.deepEqual(drag("status", "Open a"), drag("project", "Open a"));
});

test("the chosen view is saved with the folds and survives a remount", async (t) => {
  const { harness, rows, press } = mount(t, [workspace("a", api, "running")], { mode: "project", collapsed: ["g:kept"] });
  await press("By status");
  assert.deepEqual(rows(), ["- Working", "- Api", "a"]);
  harness.unmount();
  harness.mount();
  const { layout } = harness;
  assert.deepEqual(JSON.parse(JSON.stringify(layout())), { collapsed: ["g:kept"], mode: "status" });
});

test("settings saved before By status existed open in By project", () => {
  const { layoutDocument } = createLoader()("shared/settings.ts");
  assert.equal(layoutDocument.schema.parse({ collapsed: ["g:kept"] }).mode, "project");
});
