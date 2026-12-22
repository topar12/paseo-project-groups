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
  assert.equal(indicatorColor("waiting", theme), indicatorColor("running", theme));
  assert.equal(isBusyIndicator("waiting"), true);
});
