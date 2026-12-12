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
  { id: "three", title: "Latex", status: "running", parentSubagentId: "one" },
  { id: "four", title: "Failed task", status: "failed" },
  { id: "five", title: "Canceled task", status: "canceled" },
].map((item) => ({ hostId: parent.hostId, parentAgentId: parent.id, parentSubagentId: null, ...item }));

function providerHarness(workspaceLayout, getRows = () => rows) {
  return makeHarness({
    locale: "en",
    workspaceLayout,
    projects: [{ ref: project, hostId: project.hostId, displayName: "App", iconRevision: null }],
    workspaces: [{ ref: workspace, project, hostId: workspace.hostId, title: "Current work", name: "Work",
      projectDisplayName: "App", labels: [], indicator: "running", pinnedAt: null, background: false }],
    agents: [{ ref: parent, workspace, parentAgent: null, id: parent.id, hostId: parent.hostId,
      title: "Parent", status: "running", background: false, provider: "codex" }],
    // Supply the same list the provider RPC returns through the query cache.
    queryCache: ({ queryKey, enabled }) => ({
      data: enabled && queryKey[1] === "provider-subagents" ? { subagents: getRows() } : undefined,
    }),
  });
}

test("older apps without the panel API label and open the real parent", (t) => {
  const harness = providerHarness(undefined);
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const button = renderer.root.findByProps({ accessibilityLabel: "Open parent conversation for Marks" });
  act(() => button.props.onPress());
  assert.deepEqual(harness.openedAgents, [parent]);
  assert.deepEqual(harness.openedWorkspaces, []);
});

test("an unavailable subagent shows a message without switching to another conversation", (t) => {
  const harness = providerHarness(() => ({ open() { throw new Error("unavailable"); } }));
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  act(() => renderer.root.findByProps({ accessibilityLabel: "Open Marks" }).props.onPress());
  assert.match(harness.toastErrors[0], /open the subagent/);
  assert.deepEqual(harness.openedAgents, []);
  assert.deepEqual(harness.openedWorkspaces, []);
});

test("provider children are visible without separate Paseo agents, including nesting and status", async (t) => {
  let current = rows;
  const panels = [];
  const harness = providerHarness(
    (id) => ({ open: (target) => panels.push({ id, ...plain(target) }) }),
    () => current,
  );
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => renderer.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  const { RunningSpinner } = harness.load("client/running-spinner.tsx");
  const verify = () => {
    assert.ok(textOf(renderer.toJSON()).includes("Marks"));
    const marks = button("Open Marks");
    assert.equal(marks.findAllByType(RunningSpinner).length, 1);
    for (const name of ["Reader", "Failed task", "Canceled task"]) {
      assert.ok(!textOf(renderer.toJSON()).includes(name));
    }
    const nested = button("Open Latex");
    assert.ok(flattenStyle(nested.props.style).paddingLeft > flattenStyle(marks.props.style).paddingLeft);
    assert.equal(nested.props.accessibilityHint, "Working");
    act(() => marks.props.onPress());
    assert.deepEqual(panels.at(-1), {
      id: workspace.id, panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "one" },
    });
    assert.equal(harness.openedWorkspaces.at(-1), workspace);
    act(() => nested.props.onPress());
    assert.deepEqual(panels.at(-1).params, { parentAgentId: parent.id, subagentId: "three" });
    assert.deepEqual(harness.openedAgents, [], "do not redirect to the parent chat");
  };
  verify();
  await act(async () => button("Hide subagents in Current work (2)").props.onPress());
  assert.ok(!textOf(renderer.toJSON()).includes("Marks"));
  act(() => button("By relation").props.onPress());
  verify();
  current = rows.map((row) => ({ ...row, status: "completed" }));
  act(() => button("By project").props.onPress());
  assert.ok(button("Open Current work"));
  assert.equal(renderer.root.findAllByType("Pressable").filter((node) =>
    node.props.accessibilityLabel?.includes("subagents in Current work")).length, 0);
  act(() => button("By relation").props.onPress());
  assert.ok(!textOf(renderer.toJSON()).includes("Marks"));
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
    assert.deepEqual(plain(result.subagents), rows.filter((row) => row.status === "running"));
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
  assert.equal(model.providers.size, 3);
  assert.equal(model.tabRows.get(workspace.key).length, 4);
  assert.equal(model.tabChildren.get(peer.key).length, 1);
  assert.equal(model.tabChildren.get(parent.key).length, 2);
  assert.equal(model.children.size, 0);
});

test("a running worker stays visible when an intermediate agent has finished", () => {
  const { agentRelationships, relationshipRows } = createLoader()("client/relationship-model.ts");
  const inactive = ref("agent", "host-a", "idle");
  const active = ref("agent", "host-a", "live");
  const groups = [
    { key: `w:${workspace.key}`, items: [parent, inactive, active] },
    { key: `a:${parent.key}`, items: [inactive] },
    { key: `a:${inactive.key}`, items: [active] },
    { key: "idle", items: [parent, inactive] },
    { key: "live", items: [active] },
  ];
  const children = [{ ...rows[0], parentAgentId: inactive.id, parentSubagentId: "finished" }];
  const project = agentRelationships(groups, "project", children);
  assert.deepEqual([...project.tabRows.get(workspace.key)].map((row) => row.agent.id), ["live", "one"]);
  const tree = agentRelationships(groups, "relation", children);
  assert.deepEqual([...relationshipRows(tree)].map((row) => [row.agent.id, row.depth]),
    [["main", 0], ["live", 1], ["one", 1]]);
});
