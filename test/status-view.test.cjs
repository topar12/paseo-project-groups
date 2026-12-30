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

test("every workspace shows under its own status, and its project in each of those sections", (t) => {
  const { rows } = mount(t, [
    workspace("idle", api, "done"),
    workspace("asks", api, "needs_input"),
    workspace("runs", web, "running"),
    workspace("unread", web, "attention"),
    workspace("loose", null, "waiting"),
  ]);
  assert.deepEqual(rows(), [
    "- Needs input", "- Api", "asks",
    "- Ready to review", "- Web", "unread",
    "- Working", "- Web", "runs",
    "- Waiting", "loose",
    "- Done", "- Api", "idle",
  ]);
});

test("a status change moves only that workspace, and a section counts its workspaces", (t) => {
  const workspaces = [
    workspace("a", api, "running"), workspace("b", api, "running"), workspace("c", api, "done"), workspace("d", null, "done"),
  ];
  const { harness, button, rows } = mount(t, workspaces);
  const count = (label) => button(label).findAllByType("Text").at(-1).props.children;
  assert.deepEqual(rows(), ["- Working", "- Api", "a", "b", "- Done", "- Api", "c", "d"]);
  assert.deepEqual([count("Collapse Working"), count("Collapse Done")], [2, 2]);
  act(() => { workspaces[0].indicator = "attention"; harness.rerender(); });
  assert.deepEqual(rows(), ["- Ready to review", "- Api", "a", "- Working", "- Api", "b", "- Done", "- Api", "c", "d"]);
  assert.deepEqual([count("Collapse Ready to review"), count("Collapse Working")], [1, 1]);
});

test("in a section, a project's workspaces keep the order of By project", (t) => {
  const workspaces = [["b", "1"], ["a", "2"], ["c", "3"]].map(([name, day]) =>
    workspace(name, api, "running", { createdAt: `2026-01-0${day}T10:00:00Z` }));
  for (const [appearance, order] of [[{}, ["a", "b", "c"]], [{ workspaceSort: "created" }, ["c", "a", "b"]]]) {
    assert.deepEqual(mount(t, workspaces, { appearance }).rows(), ["- Working", "- Api", ...order]);
  }
});

test("inside a section the latest change comes first, and an unknown status counts as done", (t) => {
  const at = (day) => ({ statusEnteredAt: `2026-01-0${day}T10:00:00Z` });
  const { rows } = mount(t, [
    workspace("old", api, "attention", at(1)),
    // Newer, but in another section.
    workspace("idle", api, "done", at(4)),
    workspace("new", web, "attention", at(2)),
    workspace("never", docs, "done"),
    workspace("from-the-future", null, "brand-new", at(3)),
  ]);
  assert.deepEqual(rows(), [
    "- Ready to review", "- Web", "new", "- Api", "old",
    "- Done", "- Api", "idle", "from-the-future", "- Docs", "never",
  ]);
});

test("a sub-project shows under its parent in the sections it has a workspace for", (t) => {
  const { rows } = mount(t, [workspace("asks", web, "needs_input"), workspace("idle", api, "done")], {
    parents: { [web.ref.key]: api.ref.key, [docs.ref.key]: api.ref.key },
  });
  assert.deepEqual(rows(), ["- Needs input", "- Api", "- Web", "asks", "- Done", "- Api", "idle"]);
});

test("pinned workspaces stay on top, and projects with nothing else to show are left out", (t) => {
  const { rows } = mount(t, [
    workspace("pin", api, "running", { pinnedAt: "2026-01-01T10:00:00Z" }),
    workspace("helper", web, "running", { background: true }),
    workspace("free", docs, "running"),
  ]);
  assert.deepEqual(rows(), ["pin", "- Working", "- Docs", "free"]);
});

const foldIn = (status, { ref: { key } }) => `p:s:${status}:${key}`;

test("sections fold on their own, and Collapse all folds only what is on screen", async (t) => {
  // Web holds only an empty sub-project, so By project can fold it but By status does not show it.
  const { harness, rows, press } = mount(t, [workspace("a", api, "running")], {
    parents: { [docs.ref.key]: web.ref.key }, collapsed: ["g:kept"],
  });
  await press("Collapse Working");
  assert.deepEqual(rows(), ["+ Working"]);
  assert.deepEqual([...harness.savedLayouts.at(-1)], ["g:kept", "s:running"]);
  await press("Collapse all");
  assert.deepEqual([...harness.savedLayouts.at(-1)].sort(), ["g:kept", foldIn("running", api), "s:running"].sort());
  await press("Expand all");
  assert.deepEqual(rows(), ["- Working", "- Api", "a"]);
  assert.deepEqual([...harness.savedLayouts.at(-1)], ["g:kept"]);
});

test("Expand all opens what is empty right now and leaves the folds of By project alone", async (t) => {
  const { harness, press } = mount(t, [workspace("a", api, "running")], {
    collapsed: ["s:done", foldIn("done", web), `p:${web.ref.key}`, "s:running", foldIn("running", api), `p:${api.ref.key}`],
  });
  await press("Expand all");
  assert.deepEqual([...harness.savedLayouts.at(-1)], [`p:${web.ref.key}`, `p:${api.ref.key}`]);
});

test("a project in two sections folds and is renamed in one of them", async (t) => {
  const { harness, renderer, rows } = mount(t, [workspace("a", api, "running"), workspace("b", api, "done")], {
    collapsed: [`p:${api.ref.key}`],
  });
  const both = ["- Working", "- Api", "a", "- Done", "- Api", "b"];
  assert.deepEqual(rows(), both);
  const buttons = (label) => renderer.root.findAllByProps({ accessibilityLabel: label, accessibilityRole: "button" })
    .filter((node) => node.type === "Pressable");
  const [, done] = buttons("Collapse Api");
  await act(async () => done.props.onPress());
  assert.deepEqual(rows(), ["- Working", "- Api", "a", "- Done", "+ Api"]);
  assert.deepEqual([...harness.savedLayouts.at(-1)], [`p:${api.ref.key}`, foldIn("done", api)]);
  hoverRows(renderer.root);
  act(() => buttons("Actions for Api")[1].props.onPress());
  act(() => buttons("Rename")[0].props.onPress());
  assert.equal(renderer.root.findAll((node) => node.type === "TextInput").length, 1);
  assert.deepEqual(rows(), ["- Working", "- Api", "a", "- Done"]);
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
  assert.deepEqual(rows(), ["sub", "- Needs input", "- Docs", "d", "- Working", "- Api", "a"]);
});

test("a workspace without a project that is pinned while the sections are held shows only in Pinned", async (t) => {
  const workspaces = [workspace("a", api, "running"), workspace("loose", null, "running"), workspace("other", null, "running")];
  const { harness, rows, press, renderer } = mount(t, workspaces);
  await press("Actions for Api");
  workspaces[1] = { ...workspaces[1], pinnedAt: "2026-01-02T10:00:00Z" };
  act(() => harness.rerender());
  assert.deepEqual(rows().filter((row) => row === "loose"), ["loose"]);
  const { StatusHeader } = harness.load("client/rows.tsx");
  assert.equal(renderer.root.findByType(StatusHeader).props.members.length, 2);
});

test("a project put under another unfolds only the headings it lands under", async (t) => {
  const { harness, rows, press } = mount(t, [
    workspace("a", api, "running"), workspace("idle", api, "done"), workspace("b", web, "running"),
  ], { collapsed: [foldIn("running", api), foldIn("done", api)] });
  await press("Actions for Web");
  await press("Api");
  assert.deepEqual(harness.layout().collapsed, [foldIn("done", api)]);
  assert.deepEqual(rows(), ["- Working", "- Api", "a", "- Web", "b", "- Done", "+ Api"]);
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
  const badge = (mode, fold) => mount(t, workspaces, { mode, collapsed: [fold] }).button("Expand Api")
    .findAllByProps({ accessibilityRole: "text" }).map((node) => node.props.accessibilityLabel);
  assert.deepEqual([...new Set(badge("status", foldIn("attention", api)))], ["Ready to review"]);
  assert.deepEqual([...new Set(badge("status", foldIn("running", api)))], ["Working"]);
  assert.deepEqual([...new Set(badge("project", `p:${api.ref.key}`))], ["Working"]);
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
