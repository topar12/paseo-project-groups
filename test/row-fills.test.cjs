const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { colors, flattenStyle, hoverRows, makeHarness, ref, theme } = require("./helpers/loader.cjs");
const { contrast, over, themes } = require("./helpers/paseo-themes.cjs");

const names = ["plan", "api"];
const [projectRefs, workspaceRefs, agentRefs] = ["project", "workspace", "agent"].map((kind) =>
  Object.fromEntries(names.map((name) => [name, ref(kind, "host-a", `${kind}-${name}`)])));
const projects = names.map((name) => ({
  ref: projectRefs[name], hostId: "host-a", displayName: `${name}-app`, rootPath: `/${name}`, iconRevision: null,
}));
const workspaces = names.map((name) => ({
  ref: workspaceRefs[name], hostId: "host-a", id: name, name, title: name, project: projectRefs[name],
  projectDisplayName: `${name}-app`, status: "done", indicator: "done", indicatorLabel: null, statusEnteredAt: null,
  pinnedAt: null, labels: [], background: false, branch: null, createdAt: "2026-01-01T10:00:00Z",
  lastPromptAt: null, parentAgent: null, archivingAt: null, diffStat: null,
}));
// api was started by plan, so opening plan also marks api as related.
const agents = names.map((name) => ({
  ref: agentRefs[name], workspace: workspaceRefs[name], parentAgent: name === "api" ? agentRefs.plan : null,
  id: agentRefs[name].id, hostId: "host-a", title: name, status: "idle", background: false, provider: "codex",
}));

/** The sidebar in one of Paseo's themes, with plan open. */
function mount(t, themeColors, options = {}) {
  const harness = makeHarness({
    locale: "en", projects, workspaces, agents, themeColors,
    activeAgent: agentRefs.plan, activeWorkspace: workspaceRefs.plan, ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  /** A row's own background, or that of the fill behind a folded row. */
  const fill = (label) => [button(label), ...button(label).findAllByType("View")]
    .map((node) => flattenStyle(node.props.style))
    .find((style, index) => style.backgroundColor && (index === 0 || style.position === "absolute"))?.backgroundColor;
  return { root, button, fill };
}

test("the open row is as strong as the app's own, and stronger than related rows, in every theme", (t) => {
  for (const [name, { sidebar, selected, hover, colors: themeColors }] of Object.entries(themes)) {
    const { fill } = mount(t, themeColors);
    const open = contrast(fill("Open plan"), sidebar);
    const related = contrast(fill("Open api"), sidebar);
    assert.ok(open > contrast(selected, sidebar) - 0.03, `${name}: open row ${open}`);
    assert.ok(related > contrast(hover, sidebar) - 0.03, `${name}: related row ${related}`);
    assert.ok(open > related + 0.1, `${name}: open ${open} next to related ${related}`);
  }
});

test("a folded row that hides the open workspace takes its place", (t) => {
  for (const [name, { colors: themeColors }] of Object.entries(themes)) {
    const plain = mount(t, themeColors).fill("Open plan");
    const folded = mount(t, themeColors, { collapsed: [`p:${projectRefs.plan.key}`] });
    assert.equal(folded.fill("Expand plan-app"), plain, name);
  }
});

test("a row's button shows its background under the pointer, also on the open row", (t) => {
  for (const [name, { sidebar, colors: themeColors }] of Object.entries(themes)) {
    const { root, button, fill } = mount(t, themeColors);
    hoverRows(root);
    const menu = () => button("Actions for plan");
    assert.equal(menu().props.style({ pressed: false }).backgroundColor, undefined);
    act(() => menu().props.onHoverIn());
    const background = menu().props.style({ pressed: false }).backgroundColor;
    for (const ground of [sidebar, over(fill("Open plan"), sidebar)]) {
      assert.ok(contrast(background, ground) > 1.15, `${name}: ${contrast(background, ground)}`);
    }
  }
});

test("the kind of a subagent is readable text on a visible chip in every theme", () => {
  for (const [name, { sidebar, colors: themeColors }] of Object.entries(themes)) {
    const { text, ground } = colors.chipColors({ colors: themeColors });
    assert.ok(contrast(ground, sidebar) > 1.15, `${name}: chip ${contrast(ground, sidebar)}`);
    assert.ok(contrast(text, over(ground, sidebar)) > 4.4, `${name}: text ${contrast(text, over(ground, sidebar))}`);
  }
});

test("marks cut out of the sidebar use the token closest to its background", () => {
  assert.equal(colors.sidebarGround(themes.light), themes.light.sidebar);
  assert.equal(colors.sidebarGround(themes.dark), themes.dark.colors.surface0);
});

test("a text color that cannot be thinned never becomes a row's fill", () => {
  const odd = { colors: { ...theme.colors, foreground: "rgb(20, 20, 20)" } };
  assert.equal(colors.openFill(odd), theme.colors.border);
  assert.equal(colors.relatedFill(odd), theme.colors.border);
  assert.deepEqual({ ...colors.chipColors(odd) }, { text: theme.colors.foregroundMuted, ground: theme.colors.border });
});
