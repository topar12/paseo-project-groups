const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, fills, flattenStyle, makeHarness, ref, theme } = require("./helpers/loader.cjs");

// plan → api → tests, and docs → guide. Every agent works in its own workspace and project.
const names = ["plan", "api", "tests", "docs", "guide", "alone"];
const parentOf = { api: "plan", tests: "api", guide: "docs" };
const refs = (kind) => Object.fromEntries(names.map((name) => [name, ref(kind, "host-a", `${kind}-${name}`)]));
const [projectRefs, workspaceRefs, agentRefs] = ["project", "workspace", "agent"].map(refs);
const projects = names.map((name) => ({
  ref: projectRefs[name], hostId: "host-a", displayName: `${name}-app`, rootPath: `/${name}`, iconRevision: null,
}));
const workspaces = names.map((name) => ({
  ref: workspaceRefs[name], hostId: "host-a", id: name, name, title: name, project: projectRefs[name],
  projectDisplayName: `${name}-app`, status: "done", indicator: name === "api" || name === "guide" ? "running" : "done",
  indicatorLabel: null, statusEnteredAt: null, pinnedAt: null, labels: [], background: false, branch: null,
  createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, parentAgent: null, archivingAt: null, diffStat: null,
}));
const agents = names.map((name) => ({
  ref: agentRefs[name], workspace: workspaceRefs[name], parentAgent: agentRefs[parentOf[name]] ?? null,
  id: agentRefs[name].id, hostId: "host-a", title: name, status: "idle", background: false, provider: "codex",
}));
const shop = { id: "shop", name: "Shop", projects: [projectRefs.api.key, projectRefs.guide.key] };

function mount(t, options) {
  const order = [];
  const harness = makeHarness({
    locale: "en", projects, workspaces, agents, syncRect: true, ...options,
    // Every row keeps its own height, so that each line has two ends.
    rowTop(element) {
      const row = [].concat(element.props.children)[0]?.props ?? {};
      const key = row.group?.id ?? row.reference?.key ?? row.status ?? "ungrouped";
      if (!order.includes(key)) order.push(key);
      return order.indexOf(key) * 100;
    },
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const row = (label) => root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  const surface = (node) => flattenStyle(node.props.style)?.backgroundColor === fills.related;
  return {
    harness,
    row,
    hover: (label) => act(() => row(label).props.onHoverIn()),
    leave: (label) => act(() => row(label).props.onHoverOut()),
    press: (label) => act(async () => row(label).props.onPress()),
    /** The highlighted workspaces and folded headings. */
    lit: () => root
      .findAll((node) => node.type === "Pressable" && /^(Open|Expand|Collapse) (?!all$)/.test(node.props.accessibilityLabel ?? ""))
      .filter((node) => surface(node) || node.findAll((view) =>
        view.type === "View" && flattenStyle(view.props.style)?.position === "absolute" && surface(view)).length)
      .map((node) => node.props.accessibilityLabel)
      .sort(),
    /** How each family's line is drawn, by its parent. */
    lines: () => Object.fromEntries(root
      .findAll((node) => node.props.rail && node.props.tone)
      .map(({ props }) => [names.find((name) => agentRefs[name].key === props.rail.parentKey), props.tone])),
  };
}

test("a folded row stands for every family with a line that ends there", () => {
  const { foldFamilies } = createLoader()("client/relationship-model.ts");
  const families = [
    { parent: agentRefs.plan, children: [agentRefs.api] },
    { parent: agentRefs.api, children: [agentRefs.tests] },
    { parent: agentRefs.docs, children: [agentRefs.guide] },
  ];
  const behind = (...hidden) => {
    const { foldedFamilies } = foldFamilies(families, (key) =>
      hidden.some((name) => agentRefs[name].key === key) ? "p:shop" : key);
    return [...(foldedFamilies.get("p:shop") ?? [])].map(({ parent }) => parent.id.replace("agent-", ""));
  };
  assert.deepEqual(behind("api", "guide"), ["plan", "api", "docs"]);
  assert.deepEqual(behind("docs", "guide"), [], "no line ends at a row that hides both ends");
  assert.deepEqual(behind(), []);
});

test("hovering a folded row highlights every family it hides part of, and leaving brings back the open agent's", (t) => {
  const { hover, leave, lit, lines } = mount(t, {
    groups: [shop], collapsed: ["g:shop"], activeAgent: agentRefs.docs, activeWorkspace: workspaceRefs.alone,
  });
  const open = [["Expand Shop", "Open docs"], { plan: "dimmed", api: "dimmed", docs: "active" }];
  assert.deepEqual([lit(), lines()], open);
  hover("Expand Shop");
  assert.deepEqual(lit(), ["Expand Shop", "Open docs", "Open plan", "Open tests"]);
  assert.deepEqual(lines(), { plan: "active", api: "active", docs: "active" });
  leave("Expand Shop");
  assert.deepEqual([lit(), lines()], open);
  // api is a child of plan too, but plan is not in tests' own family.
  hover("Open tests");
  assert.deepEqual(lit(), ["Expand Shop", "Open tests"]);
  assert.deepEqual(lines(), { plan: "dimmed", api: "active", docs: "dimmed" });
});

test("every kind of folded row takes part in the highlight, in both directions", (t) => {
  const cases = {
    "a project": [{ collapsed: [`p:${projectRefs.guide.key}`] }, "Expand guide-app"],
    "the project a sub-project is under": [
      { parents: { [projectRefs.guide.key]: projectRefs.alone.key }, collapsed: [`p:${projectRefs.alone.key}`] },
      "Expand alone-app",
    ],
    "a group": [{ groups: [shop], collapsed: ["g:shop"] }, "Expand Shop"],
    "Ungrouped": [
      { groups: [{ id: "g", name: "Docs", projects: [projectRefs.docs.key] }], collapsed: ["u"] }, "Expand Ungrouped",
    ],
    "a By status section": [{ mode: "status", collapsed: ["s:running"] }, "Expand Working"],
  };
  for (const [kind, [options, folded]] of Object.entries(cases)) {
    const { hover, leave, lit } = mount(t, options);
    assert.deepEqual(lit(), [], kind);
    hover("Open docs");
    assert.deepEqual(lit(), [folded, "Open docs"], `${kind}, from the workspace`);
    leave("Open docs");
    hover(folded);
    assert.ok(lit().includes("Open docs") && lit().includes(folded), `${kind}, from the folded row`);
    leave(folded);
    assert.deepEqual(lit(), [], kind);
  }
});

test("the highlight of a folded row stays behind its arrow", (t) => {
  // react-native-web positions every View but not the svg of an Icon, so a View drawn before the arrow covers it.
  for (const [folded, options] of [
    ["Expand Shop", { groups: [shop], collapsed: ["g:shop"] }],
    ["Expand guide-app", { collapsed: [`p:${projectRefs.guide.key}`] }],
    ["Expand Ungrouped", { collapsed: ["u"], activeWorkspace: workspaceRefs.alone }],
    ["Expand Working", { mode: "status", collapsed: ["s:running"] }],
  ]) {
    const { row, hover } = mount(t, options);
    hover(folded);
    const [fill] = row(folded).findAll((node) =>
      node.type === "View" && [fills.open, fills.related].includes(flattenStyle(node.props.style)?.backgroundColor));
    assert.equal(fill?.props.style.zIndex, -1, folded);
    assert.equal(row(folded).findAll((node) => node.type === "Icon")[0].props.name, "ChevronRight", folded);
  }
});

test("an open row is never highlighted, and folding it under the pointer highlights at once", async (t) => {
  const { harness, hover, press, lit } = mount(t, { groups: [shop] });
  hover("Collapse Shop");
  assert.deepEqual(lit(), []);
  await press("Collapse Shop");
  assert.deepEqual(lit(), ["Expand Shop", "Open docs", "Open plan", "Open tests"]);
  await press("Expand Shop");
  assert.deepEqual(lit(), []);
  assert.equal(harness.savedLayouts.length, 2);
});

test("no highlight stays behind when the hovered folded row goes away", async (t) => {
  const { hover, press, lit } = mount(t, { groups: [shop], collapsed: ["g:shop", `p:${projectRefs.docs.key}`] });
  hover("Expand docs-app");
  assert.deepEqual(lit(), ["Expand Shop", "Expand docs-app"]);
  await press("Collapse Ungrouped");
  assert.deepEqual(lit(), []);
});

test("the other lines keep their strength when the open agent's own line is behind one folded row", (t) => {
  const { lit, lines } = mount(t, {
    groups: [{ ...shop, projects: [projectRefs.plan.key, projectRefs.api.key] }], collapsed: ["g:shop"],
    activeAgent: agentRefs.api, activeWorkspace: workspaceRefs.api,
  });
  assert.deepEqual(lines(), { api: "default", docs: "default" });
  assert.deepEqual(lit(), []);
});

test("without lines between workspaces, folded rows are not highlighted either", (t) => {
  const { hover, lit } = mount(t, { groups: [shop], collapsed: ["g:shop"], appearance: { showRelations: false } });
  hover("Expand Shop");
  assert.deepEqual(lit(), []);
});

test("two highlighted lines that cross keep the gap of two ordinary lines", (t) => {
  const { RelationshipRail, assignLanes } = createLoader()("client/relationship-rail.tsx");
  const { rails, laneCount } = assignLanes([
    { parentKey: "outer", parent: 20, children: [{ key: "a", y: 160 }], top: 20, bottom: 160 },
    { parentKey: "inner", parent: 100, children: [{ key: "b", y: 240 }], top: 100, bottom: 240 },
  ]);
  const gaps = (activeParentKeys) => {
    let renderer;
    act(() => { renderer = create(React.createElement(RelationshipRail, { rails, laneCount, activeParentKeys, theme })); });
    t.after(() => act(() => renderer.unmount()));
    return renderer.root.findAll((node) => node.type === "View" && node.props.testID === "rail-bridge-halo")
      .map(({ props: { style } }) => [style.left, style.top, style.width, style.height]);
  };
  assert.equal(gaps(new Set()).length, 1);
  assert.deepEqual(gaps(new Set(["outer", "inner"])), gaps(new Set()));
  assert.notDeepEqual(gaps(new Set(["inner"])), gaps(new Set()));
});
