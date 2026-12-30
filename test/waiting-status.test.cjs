const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createLoader, makeHarness, ref, theme } = require("./helpers/loader.cjs");

const LABELS = { en: "Waiting", ko: "대기 중", "zh-CN": "等待中", es: "En espera" };

const project = { ref: ref("project", "host-a", "p1"), hostId: "host-a", displayName: "One", rootPath: "/p1", iconRevision: null };
const workspace = {
  ref: ref("workspace", "host-a", "w1"),
  hostId: "host-a",
  project: project.ref,
  projectDisplayName: "One",
  id: "w1",
  name: "Build",
  title: "Build",
  status: "waiting",
  statusEnteredAt: null,
  indicator: "waiting",
  indicatorLabel: null,
  pinnedAt: null,
  labels: [],
  background: false,
  branch: null,
  createdAt: "2026-01-01T10:00:00Z",
  lastPromptAt: null,
  parentAgent: null,
  archivingAt: null,
  diffStat: null,
};

// Paseo 0.21 added the "waiting" status; a folded project skipped it and showed no status at all.
for (const [locale, label] of Object.entries(LABELS)) {
  test(`a folded project shows its waiting workspace in ${locale}`, (t) => {
    const harness = makeHarness({
      locale,
      projects: [project],
      workspaces: [workspace],
      collapsed: [`p:${project.ref.key}`],
      appearance: { showFoldedStatus: true },
    });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    assert.ok(renderer.root.findAllByProps({ accessibilityLabel: label }).length > 0);
  });
}

test("waiting looks and archives like running", () => {
  const { indicatorColor, isBusyIndicator } = createLoader()("client/rows.tsx");
  assert.ok(theme.colors.accent);
  assert.equal(indicatorColor("waiting", theme, null), indicatorColor("running", theme, null));
  assert.equal(isBusyIndicator("waiting"), true);
});

test("waiting work has the color chosen for running work, in every view and on a folded project", (t) => {
  const agent = {
    ref: ref("agent", "host-a", "agent"), workspace: workspace.ref, title: "Agent", status: "idle", background: false,
    createdAt: "2026-01-01T10:00:00Z", requiresAttention: false, attentionReason: null, parentAgent: null,
  };
  const pink = "#D6409F";
  for (const runningColor of [null, pink]) {
    const color = runningColor ?? theme.colors.accent;
    const mount = (mode, collapsed = []) => {
      const harness = makeHarness({
        locale: "en", mode, collapsed, projects: [project], workspaces: [workspace], agents: [agent], appearance: { runningColor },
      });
      const { root } = harness.mount();
      t.after(() => harness.unmount());
      return { root, StatusDot: harness.load("client/rows.tsx").StatusDot };
    };
    for (const mode of ["project", "relation", "status"]) {
      const { root, StatusDot } = mount(mode);
      assert.deepEqual(root.findAllByType(StatusDot).map((dot) => dot.props.color), [color], mode);
    }
    const badge = mount("project", [`p:${project.ref.key}`]).root
      .find((node) => node.type === "View" && node.props.accessibilityLabel === "Waiting");
    assert.equal(badge.findAllByType("View").at(-1).props.style.backgroundColor, color);
  }
});
