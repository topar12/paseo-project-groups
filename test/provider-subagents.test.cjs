const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, makeHarness, ref, plain, textOf, flattenStyle } = require("./helpers/loader.cjs");

const project = ref("project", "host-a", "project");
const workspace = ref("workspace", "host-a", "work");
const parent = ref("agent", "host-a", "main");
const rows = [
  { id: "one", title: "Marks", status: "running" },
  { id: "two", title: "Reader", status: "completed" },
  { id: "three", title: "Latex", status: "failed", parentSubagentId: "one" },
].map((item) => ({ hostId: parent.hostId, parentAgentId: parent.id, parentSubagentId: null, ...item }));

test("provider children are visible without separate Paseo agents, including nesting and status", async (t) => {
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: project, hostId: project.hostId, displayName: "App", iconRevision: null }],
    workspaces: [{ ref: workspace, project, hostId: workspace.hostId, title: "Current work", name: "Work",
      projectDisplayName: "App", labels: [], indicator: "running", pinnedAt: null, background: false }],
    agents: [{ ref: parent, workspace, parentAgent: null, id: parent.id, hostId: parent.hostId,
      title: "Parent", status: "running", background: false, provider: "codex" }],
    // Supply the same list the provider RPC returns through the query cache.
    queryCache: ({ queryKey, enabled }) => ({
      data: enabled && queryKey[1] === "provider-subagents" ? { subagents: rows } : undefined,
    }),
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => renderer.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  const { RunningSpinner } = harness.load("client/running-spinner.tsx");
  const verify = () => {
    assert.ok(textOf(renderer.toJSON()).includes("Marks"));
    const marks = button("Open parent conversation for Marks");
    assert.equal(marks.findAllByType(RunningSpinner).length, 1);
    assert.equal(button("Open parent conversation for Reader").findAllByType(RunningSpinner).length, 0);
    const nested = button("Open parent conversation for Latex");
    assert.ok(flattenStyle(nested.props.style).paddingLeft > flattenStyle(marks.props.style).paddingLeft);
    assert.equal(nested.props.accessibilityHint, "Failed");
    act(() => marks.props.onPress());
    assert.equal(harness.openedAgents.at(-1), parent);
  };
  verify();
  await act(async () => button("Hide subagents in Current work (3)").props.onPress());
  assert.ok(!textOf(renderer.toJSON()).includes("Marks"));
  act(() => button("By relation").props.onPress());
  verify();
});

test("only local parents are queried and only sidebar fields are returned", async () => {
  const load = createLoader();
  const calls = [];
  const connection = load("server/daemon.ts").createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "host-a" }),
    listProviderSubagents: async (id) => {
      calls.push(id);
      if (id === "gone") throw new Error("gone");
      return { subagents: rows.map((item) => ({ ...item, description: "private task", cwd: "/path" })) };
    },
  }));
  try {
    const read = load("server/workspace-actions.ts").createWorkspaceActions(connection).subagents;
    const result = await read({ parents: [parent, { id: "other", hostId: "host-b" }, { id: "gone", hostId: "host-a" }] });
    assert.deepEqual(calls.sort(), ["gone", "main"]);
    assert.deepEqual(plain(result.subagents), rows);
  } finally {
    await connection.close();
  }
});

test("scope provider ids to the correct parent, ignore foreign results and avoid duplicate tabs", () => {
  const { agentRelationships } = createLoader()("client/relationship-model.ts");
  const peer = ref("agent", "host-a", "peer");
  const tab = ref("agent", "host-a", "native");
  const model = agentRelationships([
    { key: `w:${workspace.key}`, items: [parent, peer, tab] },
    { key: `a:${parent.key}`, items: [tab] },
  ], "project", [
    ...rows, rows[0], { ...rows[0], parentAgentId: peer.id },
    { ...rows[0], hostId: "host-b" }, { ...rows[0], id: tab.id },
  ]);
  assert.equal(model.providers.size, 4);
  assert.equal(model.tabRows.get(workspace.key).length, 5);
  assert.equal(model.tabChildren.get(peer.key).length, 1);
  assert.equal(model.tabChildren.get(parent.key).length, 3);
  assert.equal(model.children.size, 0);
});
