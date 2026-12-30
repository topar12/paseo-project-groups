const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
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

function providerHarness(workspaceLayout, getRows = () => rows, options = {}) {
  return makeHarness({
    locale: "en",
    workspaceLayout,
    projects: [{ ref: project, hostId: project.hostId, displayName: "App", iconRevision: null }],
    workspaces: [{ ref: workspace, project, hostId: workspace.hostId, title: "Current work", name: "Work",
      projectDisplayName: "App", labels: [], indicator: "running", pinnedAt: null, background: false }],
    agents: [{ ref: parent, workspace, parentAgent: null, id: parent.id, hostId: parent.hostId,
      title: "Parent", status: "running", background: false, provider: "codex" }],
    // Supply the same list the provider RPC returns through the query cache.
    queryCache: ({ queryKey }) => ({
      data: queryKey[1] === "provider-subagents" ? { subagents: getRows() } : undefined,
    }),
    ...options,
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

test("a subagent of another host opens the real parent, because its panel opens only on the plugin's host", (t) => {
  const opened = [];
  const harness = providerHarness((id) => ({ open: (input) => opened.push([id, input]) }),
    () => rows.map((row) => ({ ...row, otherHost: true })));
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  act(() => renderer.root.findByProps({ accessibilityLabel: "Open parent conversation for Marks" }).props.onPress());
  assert.deepEqual(harness.openedAgents.map((agent) => agent.id), [parent.id]);
  assert.deepEqual(opened, []);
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

test("a subagent opens in the Explorer on a wide screen, and where Paseo puts it on a narrow one", (t) => {
  for (const compact of [false, true]) {
    const opened = [];
    const harness = providerHarness((id) => ({ open: (...input) => opened.push([id, ...input]) }), undefined, { compact });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    act(() => renderer.root.findByProps({ accessibilityLabel: "Open Marks" }).props.onPress());
    assert.equal(opened.length, 1);
    const [id, target, options] = plain(opened[0]);
    assert.equal(id, workspace.id);
    assert.deepEqual(target.params, { parentAgentId: parent.id, subagentId: "one" });
    // On a narrow screen the Explorer placement would put it behind the file panel.
    assert.deepEqual(options ?? null, compact ? null : { placement: { type: "explorer" } });
  }
});

test("the Explorer keeps one subagent, and tabs elsewhere stay open", (t) => {
  // One case opens in the Explorer. In the other the subagent has a tab in the middle, and Paseo shows that.
  for (const paneId of ["explorer", "main"]) {
    const closed = [];
    const harness = providerHarness(() => ({
      open: () => ({ tabId: "worker", paneId }),
      get: () => ({
        panes: [{ id: "main", kind: "main" }, { id: "explorer", kind: "explorer" }],
        focusedTabId: "worker",
        tabs: [
          { id: "files", paneId: "explorer", panelId: "paseo/files", params: {} },
          { id: "earlier", paneId: "explorer", panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "three" } },
          { id: "middle", paneId: "main", panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "four" } },
          { id: "worker", paneId, panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "one" } },
        ],
      }),
      close: (id) => closed.push(id),
    }));
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    act(() => renderer.root.findByProps({ accessibilityLabel: "Open Marks" }).props.onPress());
    assert.deepEqual(closed, paneId === "explorer" ? ["earlier"] : []);
    assert.deepEqual(harness.toastErrors, []);
  }
});

test("a subagent that covers its parent's conversation moves to the Explorer, and one in its own pane stays", (t) => {
  // Paseo's own list of subagents opens them in the pane of the parent's chat.
  for (const paneId of ["main", "second"]) {
    const calls = [];
    const harness = providerHarness(() => ({
      get: () => ({
        panes: [{ id: "main", kind: "main" }, { id: "second", kind: "main" }],
        focusedTabId: "worker",
        tabs: [
          { id: "other", paneId: "second", panelId: "paseo/agent", params: { agentId: "other" } },
          { id: "chat", paneId: "main", panelId: "paseo/agent", params: { agentId: parent.id } },
          { id: "worker", paneId, panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "one" } },
        ],
      }),
      move: (...input) => calls.push(["move", ...input]),
      open: (target) => void calls.push(["open", target.params.subagentId]),
    }));
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    act(() => renderer.root.findByProps({ accessibilityLabel: "Open Marks" }).props.onPress());
    const open = ["open", "one"];
    assert.deepEqual(plain(calls), paneId === "main" ? [["move", "worker", { type: "explorer" }], open] : [open]);
  }
});

test("an agent hired in its parent's workspace opens in the Explorer on a wide screen, and as a tab otherwise", (t) => {
  const elsewhere = ref("workspace", "host-a", "elsewhere");
  const parentElsewhere = ref("agent", "host-a", "boss");
  const agent = (item, home, parentAgent, title) => ({ ref: item, workspace: home, parentAgent, id: item.id,
    hostId: item.hostId, title, status: "running", background: false, provider: "claude" });
  const hired = ref("agent", "host-a", "hired");
  const fromAfar = ref("agent", "host-a", "afar");
  const open = ({ compact = false, api = true, fails = false, label = "Open Hired" }) => {
    const opened = [];
    const layout = (id) => ({
      open: (...input) => {
        if (fails) throw new Error("unavailable");
        opened.push([id, ...input]);
      },
    });
    const harness = providerHarness(api ? layout : undefined, () => [], {
      compact,
      workspaces: [workspace, elsewhere].map((item) => ({ ref: item, project, hostId: item.hostId, title: item.id, name: item.id,
        projectDisplayName: "App", labels: [], indicator: "running", pinnedAt: null, background: false })),
      agents: [agent(parent, workspace, null, "Parent"), agent(hired, workspace, parent, "Hired"),
        agent(parentElsewhere, elsewhere, null, "Boss"), agent(fromAfar, workspace, parentElsewhere, "Afar")],
    });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    act(() => renderer.root.findByProps({ accessibilityLabel: label }).props.onPress());
    assert.deepEqual(harness.toastErrors, []);
    return { opened: plain(opened), chats: harness.openedAgents.map((item) => item.id), workspaces: harness.openedWorkspaces.map((item) => item.id) };
  };
  const beside = [workspace.id, { panelId: "paseo/agent", params: { agentId: hired.id } }, { placement: { type: "explorer" } }];
  assert.deepEqual(open({}), { opened: [beside], chats: [], workspaces: [workspace.id] });
  const asTab = { opened: [], chats: [hired.id], workspaces: [] };
  assert.deepEqual(open({ compact: true }), asTab);
  assert.deepEqual(open({ api: false }), asTab);
  assert.deepEqual(open({ fails: true }), asTab);
  // Its parent's conversation is in another workspace, so there is nothing to keep in view.
  assert.deepEqual(open({ label: "Open Afar" }), { opened: [], chats: [fromAfar.id], workspaces: [] });
});

test("on a narrow screen a subagent left in the Explorer comes to the front, and one over the workspace stays", (t) => {
  for (const paneId of ["explorer", null]) {
    const calls = [];
    const tab = (id, subagentId) => ({ id, paneId, panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId } });
    const harness = providerHarness(() => ({
      get: () => ({ focusedTabId: null, tabs: [tab("other", "three"), tab("worker", "one")] }),
      move: (...input) => calls.push(["move", ...input]),
      open: () => calls.push(["open"]),
    }), undefined, { compact: true });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    act(() => renderer.root.findByProps({ accessibilityLabel: "Open Marks" }).props.onPress());
    assert.deepEqual(plain(calls), paneId ? [["move", "worker", { type: "focused" }], ["open"]] : [["open"]]);
  }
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

test("only local parents are queried, and only sidebar fields and the first line of the task are returned", async () => {
  const load = createLoader();
  const calls = [];
  const connection = load("server/daemon.ts").createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "host-a" }),
    listProviderSubagents: async (id) => {
      calls.push(id);
      if (id === "gone") throw new Error("gone");
      return { subagents: rows.map((item) => ({ ...item, description: "\n  Check the layout \nprivate details", cwd: "/path" })) };
    },
  }));
  try {
    const read = load("server/workspace-actions.ts").createWorkspaceActions(connection).subagents;
    const result = await read({ parents: [parent, { id: "other", hostId: "host-b" }, { id: "gone", hostId: "host-a" }] });
    assert.deepEqual(calls.sort(), ["gone", "main"]);
    assert.deepEqual(plain(result.subagents),
      rows.filter((row) => row.status === "running").map((row) => ({ ...row, description: "Check the layout" })));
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

test("provider model and effort come from the worker, including partial and provider-formatted labels", (t) => {
  const workers = [
    { ...rows[0], model: "gpt-6.2-sol", thinkingOptionId: "high" },
    { ...rows[2], subtitle: "Opus 4.6 · Extra High" },
    { ...rows[0], id: "four", title: "Model only", model: "gpt-5" },
    { ...rows[0], id: "five", title: "Effort only", thinkingOptionId: "medium" },
  ];
  const harness = providerHarness(() => ({ open() {} }), () => workers);
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  for (const mode of ["By project", "By relation"]) {
    act(() => renderer.root.findByProps({ accessibilityLabel: mode }).props.onPress());
    for (const [name, detail] of [["Marks", "GPT-6.2 Sol · High"],
      ["Latex", "Opus 4.6 · Extra High"], ["Model only", "GPT-5"], ["Effort only", "Medium"]]) {
      const row = renderer.root.findByProps({ accessibilityLabel: "Open " + name });
      assert.ok(textOf(row).includes(detail), `${mode}: ${textOf(row)}`);
      assert.ok(row.props.accessibilityHint.includes(detail));
    }
  }
});

test("models and efforts have the names of Paseo's own model list", (t) => {
  const names = [
    ["gpt-6.2-sol", "high", "GPT-6.2 Sol · High"],
    ["claude-opus-5-6", "xhigh", "Opus 5.6 · Extra High"],
    ["claude-sonnet-5", "ultracode", "Sonnet 5 · Ultra Code"],
    ["claude-opus-4-8[1m]", "max", "Opus 4.8 1M · Max"],
    ["claude-haiku-4-5-20251001", undefined, "Haiku 4.5"],
    ["claude-opus-4-20250514", undefined, "Opus 4"],
    // Ids of other shapes stay as they are.
    ["claude-opus-5-6-custom", undefined, "claude-opus-5-6-custom"],
    ["glm-5.2", undefined, "glm-5.2"],
  ];
  const workers = names.map(([model, thinkingOptionId], index) =>
    ({ ...rows[0], id: `w${index}`, title: `Worker ${index}`, model, thinkingOptionId }));
  const harness = providerHarness(() => ({ open() {} }), () => workers);
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  assert.deepEqual(
    names.map((_, index) => textOf(root.findByProps({ accessibilityLabel: `Open Worker ${index}` })).slice(`Worker ${index}`.length)),
    names.map(([, , name]) => name),
  );
});

test("a subagent's row says what it does, with its kind as a pill and the model after it", (t) => {
  const workers = [
    { ...rows[0], id: "a", title: "scout", description: "Find where retry delays are computed", subtitle: "gpt-5 (openai)" },
    { ...rows[0], id: "b", title: "scout", description: "List the callers", subtitle: "scout · Sonnet · High" },
    { ...rows[0], id: "c", title: "Reader", subtitle: "Reader" },
    { ...rows[0], id: "d", title: null, description: "Untitled work" },
    { ...rows[0], id: "e", title: "Same", description: "Same" },
  ];
  const harness = providerHarness(() => ({ open() {} }), () => workers);
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  for (const mode of ["By project", "By relation", "By status"]) {
    act(() => renderer.root.findByProps({ accessibilityLabel: mode }).props.onPress());
    for (const [name, pill, detail] of [
      ["Find where retry delays are computed", "scout", "gpt-5 (openai)"],
      ["List the callers", "scout", "Sonnet · High"],
      ["Reader", null, null],
      ["Untitled work", null, null],
      ["Same", null, null],
    ]) {
      const row = renderer.root.findByProps({ accessibilityLabel: "Open " + name, accessibilityRole: "button" });
      const texts = row.findAllByType("Text").map(textOf);
      assert.deepEqual(texts, [pill, name, detail].filter(Boolean), `${mode}: ${name}`);
      assert.equal(row.props.accessibilityHint, ["Working", pill, detail].filter(Boolean).join(", "));
    }
  }
});

test("omp's title is split into the kind of worker and its model", async () => {
  const load = createLoader();
  const connection = load("server/daemon.ts").createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "host-a" }),
    listProviderSubagents: async () => ({ subagents: [
      { ...rows[0], provider: "omp", title: "scout · gpt-5 (openai)", description: "x".repeat(5000) },
      { ...rows[0], provider: "omp", title: "scout", description: null },
      { ...rows[0], provider: "claude", title: "Fix a · b" },
    ] }),
  }));
  try {
    const { subagents } = await load("server/workspace-actions.ts").createWorkspaceActions(connection).subagents({ parents: [parent] });
    assert.deepEqual(plain(subagents), [
      { ...rows[0], title: "scout", subtitle: "gpt-5 (openai)", description: "x".repeat(200) },
      { ...rows[0], title: "scout" },
      { ...rows[0], title: "Fix a · b" },
    ]);
  } finally {
    await connection.close();
  }
});

test("the local reader uses only the two matching Codex thread fields and tolerates absent data", (t) => {
  const { mkdtempSync, rmSync, existsSync } = require("node:fs");
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  const { DatabaseSync } = require("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "project-groups-codex-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "state_5.sqlite");
  const { readCodexModels } = createLoader()("server/codex-models.ts");
  assert.equal(readCodexModels(["a"], file).size, 0);
  assert.equal(existsSync(file), false);
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE threads(id TEXT PRIMARY KEY, model TEXT, reasoning_effort TEXT, title TEXT)");
  db.exec("INSERT INTO threads VALUES ('a','gpt-6.2-sol','high','private'),('b','other','max','unrelated')");
  assert.deepEqual(plain([...readCodexModels(["a", "missing"], file)]),
    [["a", { model: "gpt-6.2-sol", thinkingOptionId: "high" }]]);
  db.exec("DROP TABLE threads");
  db.close();
  assert.equal(readCodexModels(["a"], file).size, 0);
});

test("metadata lookup is scoped to running Codex workers returned for a local parent", async () => {
  const load = createLoader();
  const queried = [];
  const connection = load("server/daemon.ts").createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "host-a" }),
    listProviderSubagents: async () => ({ subagents: [
      { ...rows[0], provider: "codex" }, { ...rows[1], provider: "codex" },
      { ...rows[2], provider: "claude", subtitle: "Sonnet · High" },
      { ...rows[0], id: "wrong", parentAgentId: "wrong", provider: "codex" },
    ] }),
  }));
  try {
    const actions = load("server/workspace-actions.ts").createWorkspaceActions(connection, (ids) => {
      queried.push(...ids);
      return new Map([["one", { model: "gpt-6.2-sol", thinkingOptionId: "high" }]]);
    });
    const output = await actions.subagents({ parents: [parent] });
    const parsed = load("shared/rpc.ts").providerSubagentsRpc.output.parse(output);
    assert.deepEqual(queried, ["one"]);
    assert.deepEqual(plain(parsed.subagents), [
      { ...rows[0], model: "gpt-6.2-sol", thinkingOptionId: "high" },
      { ...rows[2], subtitle: "Sonnet · High" },
    ]);
  } finally {
    await connection.close();
  }
});

test("the workspace row returns to the owner of a focused provider panel even after its worker finishes", (t) => {
  for (const completed of [false, true]) {
    const other = ref("agent", "host-a", "other");
    let focusedTabId = "worker";
    const harness = makeHarness({
      locale: "en", activeWorkspace: workspace, activeAgent: completed ? null : parent,
      projects: [{ ref: project, hostId: project.hostId, displayName: "App", iconRevision: null }],
      workspaces: [{ ref: workspace, project, hostId: workspace.hostId, title: "Current work", name: "Work",
        projectDisplayName: "App", labels: [], indicator: "done", pinnedAt: null, background: false }],
      agents: [other, parent].map((ref) => ({ ref, workspace, parentAgent: null, id: ref.id, hostId: ref.hostId,
        title: ref.id, status: "idle", background: false, provider: "codex" })),
      queryCache: ({ queryKey }) => ({
        data: queryKey[1] === "provider-subagents" ? { subagents: completed ? [] : rows } : undefined,
      }),
      workspaceLayout: (id) => ({
        get: () => ({
          focusedTabId,
          tabs: [
            { id: "unfocused", panelId: "paseo/subagent", params: { parentAgentId: other.id, subagentId: "other" } },
            { id: "worker", panelId: "paseo/subagent", params: { parentAgentId: parent.id, subagentId: "one" } },
            { id: "file", panelId: "paseo/file", params: { path: "README.md" } },
          ],
        }),
      }),
    });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    const click = () => act(() => renderer.root.findByProps({ accessibilityLabel: "Open Current work" }).props.onPress());
    click();
    assert.deepEqual(harness.openedAgents, [parent], "use the focused tab's owner, not the first workspace root");
    assert.deepEqual(harness.openedWorkspaces, []);
    focusedTabId = "file";
    click();
    assert.deepEqual(harness.openedWorkspaces, [workspace], "a file tab keeps ordinary workspace navigation");
    assert.deepEqual(harness.openedAgents, [parent]);
  }
});

/** The hook with the real query library: how that moves from one key to the next matters here. */
/** `hosts` are the other hosts that the app is connected to: host id -> its Paseo API. */
function mountSubagents(t, hosts = {}) {
  const query = require("@tanstack/react-query");
  const requests = [];
  const rpc = ({ parents }) => new Promise((resolve, reject) => {
    requests.push({
      ids: Array.from(parents, (item) => item.id),
      answer: (subagents, unread) => resolve({ hostId: "host-a", subagents, unread }),
      fail: () => reject(new Error("No connection")),
    });
  });
  const load = createLoader({
    "@tanstack/react-query": query,
    "@getpaseo/plugin/client": {
      // The app returns the same function on every render too.
      useRpc: () => rpc,
      getPaseoClient: (hostId) => {
        if (!hosts[hostId]) throw new Error(`Paseo host is disconnected: ${hostId}`);
        return hosts[hostId];
      },
    },
  });
  const { useProviderSubagents } = load("client/provider-subagents.ts");
  const client = new query.QueryClient();
  let rendered = [];
  let list = [];
  const Probe = ({ live, idle }) => {
    list = useProviderSubagents([{ key: "live", items: live }, { key: "idle", items: idle }]);
    rendered = Array.from(list, (item) => item.id);
    return null;
  };
  const element = (live, idle) =>
    React.createElement(query.QueryClientProvider, { client }, React.createElement(Probe, { live, idle }));
  let renderer;
  t.after(() => act(() => renderer.unmount()));
  const take = (ids) => requests.splice(requests.findIndex((request) => request.ids.join() === ids.join()), 1)[0];
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  // Without a window the query library takes this for a server, where it never asks again by itself.
  query.environmentManager.setIsServer(() => false);
  t.after(() => query.environmentManager.setIsServer(() => true));
  // The query library passes its results on in timers of 0 ms.
  const settle = async () => {
    for (let round = 0; round < 3; round++) {
      await new Promise(setImmediate);
      t.mock.timers.tick(0);
    }
  };
  return {
    rendered: () => rendered,
    rows: () => list,
    /** The parents of every request without an answer. */
    open: () => requests.map((request) => request.ids),
    show: (live, idle) => act(async () => {
      if (renderer) renderer.update(element(live, idle));
      else renderer = create(element(live, idle));
      await settle();
    }),
    answer: (ids, subagents = [], unread = []) => act(async () => {
      take(ids).answer(subagents, unread);
      await settle();
    }),
    fail: (ids) => act(async () => {
      take(ids).fail();
      await settle();
    }),
    tick: (ms) => act(async () => {
      t.mock.timers.tick(ms);
      await settle();
    }),
  };
}

test("subagents stay in place while an agent starts or stops, and finished ones do not come back", async (t) => {
  const peer = ref("agent", "host-a", "peer");
  const { show, answer, rendered } = mountSubagents(t);
  const marks = { ...rows[0], id: "marks" };
  const survey = { ...rows[0], id: "survey", parentAgentId: peer.id };

  await show([parent, peer], []);
  assert.deepEqual(rendered(), []);
  await answer(["main", "peer"], [marks, survey]);
  assert.deepEqual(rendered(), ["marks", "survey"]);

  // The parent of marks stops: it leaves one list for the other, and neither has an answer yet.
  await show([peer], [parent]);
  assert.deepEqual(rendered().toSorted(), ["marks", "survey"], "before any answer");
  await answer(["peer"], [survey]);
  assert.deepEqual(rendered().toSorted(), ["marks", "survey"], "after the first of two answers");
  await answer(["main"]);
  assert.deepEqual(rendered(), ["survey"]);

  // It starts again with the same two parents as at first, but without its old subagent.
  await show([parent, peer], []);
  assert.deepEqual(rendered(), ["survey"]);
  await answer(["main", "peer"], [survey]);
  assert.deepEqual(rendered(), ["survey"]);
});

test("when an agent starts or stops, only that one is asked again and not every idle one", async (t) => {
  const [a, b, c] = ["a", "b", "c"].map((id) => ref("agent", "host-a", id));
  const { show, answer, fail, tick, open, rendered } = mountSubagents(t);
  const work = (id, agent) => ({ ...rows[0], id, parentAgentId: agent.id });

  await show([], [a, b, c]);
  assert.deepEqual(open(), [["a", "b", "c"]]);
  // It starts before the first answer, which the others still wait for.
  await show([a], [b, c]);
  assert.deepEqual(open(), [["a", "b", "c"], ["a"]]);
  await answer(["a", "b", "c"], [work("old", a), work("late", c)]);
  assert.deepEqual(rendered(), ["late"]);
  await answer(["a"], [work("new", a)]);
  assert.deepEqual(rendered(), ["new", "late"]);

  // It stops: b had nothing to show and is left alone. c still has a subagent at work.
  await show([], [a, b, c]);
  assert.deepEqual(open(), [["a", "c"]]);
  await answer(["a", "c"]);
  assert.deepEqual(rendered(), []);
  await tick(60_000);
  assert.deepEqual(open(), [], "nothing left to ask for");

  // Without an answer it is asked again later, and only it.
  await show([b], [a, c]);
  await answer(["b"]);
  await show([], [a, b, c]);
  await answer(["b"], [], ["b"]);
  await tick(10_000);
  assert.deepEqual(open(), [["b"]]);
  // The whole request can fail too.
  await fail(["b"]);
  await tick(1_000);
  assert.deepEqual(open(), [["b"]]);
  await answer(["b"], [work("found", b)]);
  assert.deepEqual(rendered(), ["found"]);
});

/** The app's API for another host. `answers` maps an agent id to a promise of its subagents. */
function otherHost(answers, calls = []) {
  return {
    agents: {
      ref: (id) => ({
        providerSubagents: {
          list: async () => {
            calls.push(id);
            return { subagents: await answers[id] ?? [] };
          },
        },
      }),
    },
  };
}

test("subagents of other hosts come through the app, and a slow host holds up only its own", async (t) => {
  const [far, idle] = ["far", "far-idle"].map((id) => ref("agent", "host-b", id));
  const calls = [];
  let answerFar;
  const hosts = {
    "host-b": otherHost({
      far: new Promise((resolve) => { answerFar = resolve; }),
      "far-idle": [{ ...rows[0], hostId: undefined, id: "done", parentAgentId: "far-idle", status: "completed" }],
    }, calls),
  };
  const { show, answer, open, rendered, rows: shown, tick } = mountSubagents(t, hosts);

  await show([parent, far], [idle]);
  assert.deepEqual(open(), [["main"], ["far"], ["far-idle"]], "until the plugin's host is known");
  await answer(["main"], [{ ...rows[0], id: "near" }]);
  assert.deepEqual(rendered(), ["near"], "the other host has not answered yet");
  await answer(["far"]);
  await answer(["far-idle"]);
  assert.deepEqual(rendered(), ["near"]);

  await act(async () => { answerFar([{ id: "away", parentAgentId: "far", provider: "claude", title: "Scout", status: "running",
    description: "Check the layout\nprivate details", subtitle: "Scout · Opus 5.6 · High", cwd: "/path" }]); });
  await tick(0);
  assert.deepEqual(rendered(), ["near", "away"]);
  assert.deepEqual(plain(shown()[1]), { hostId: "host-b", otherHost: true, parentAgentId: "far", parentSubagentId: null, id: "away",
    title: "Scout", status: "running", description: "Check the layout", subtitle: "Scout · Opus 5.6 · High" });

  // From now on the plugin's daemon is asked only for its own host, and an idle agent not at all.
  calls.length = 0;
  await tick(4_000);
  assert.deepEqual(open(), [["main"]]);
  assert.deepEqual(calls, ["far"]);
});

test("a host that is offline is asked again, and an app without the subagent API shows none", async (t) => {
  const [far, idle, old] = [["host-b", "far"], ["host-b", "far-idle"], ["host-c", "old"]].map(([host, id]) => ref("agent", host, id));
  const work = (id) => [{ ...rows[0], id: `${id}-work`, parentAgentId: id }];
  const hosts = { "host-c": { agents: { ref: () => ({}) } } };
  const { show, answer, tick, rendered } = mountSubagents(t, hosts);

  await show([parent, far, old], [idle]);
  for (const id of ["main", "far", "old", "far-idle"]) await answer([id]);
  await tick(1_000); // One more try, as for every request.
  assert.deepEqual(rendered(), []);

  hosts["host-b"] = otherHost({ far: work("far"), "far-idle": work("far-idle") });
  await tick(10_000);
  assert.deepEqual(rendered(), ["far-work", "far-idle-work"]);

  // It goes offline again: what was at work stays until it can answer.
  const online = hosts["host-b"];
  delete hosts["host-b"];
  await tick(4_000);
  await tick(1_000);
  assert.deepEqual(rendered(), ["far-work", "far-idle-work"]);
  hosts["host-b"] = otherHost({});
  await tick(4_000);
  await tick(4_000);
  assert.deepEqual(rendered(), []);
  assert.notEqual(online, hosts["host-b"]);
});
