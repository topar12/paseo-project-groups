const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, makeHarness, ref, theme } = require("./helpers/loader.cjs");

const icons = (renderer) =>
  renderer.root.findAll((node) => node.type === "Icon").map((node) => [node.props.name, node.props.size]);

function mark(RunningSpinner, kind, size = 12, key = `${kind}-${size}`) {
  return React.createElement(RunningSpinner, { key, kind, size, color: theme.colors.accent });
}

test("on phones, every mark with the same motion shares one native loop", () => {
  const started = [];
  const stopped = [];
  // A fake Animated that records which clock each loop drives and what each mark interpolates.
  const load = createLoader({
    "react-native": {
      Platform: { OS: "ios" },
      Animated: {
        View: "AnimatedView",
        Value: class {
          interpolate(config) {
            return { clock: this, config };
          }
          setValue() {}
        },
        timing: (value, config) => ({ value, config }),
        loop: (timing) => ({
          start: () => started.push(timing),
          stop: () => stopped.push(timing),
        }),
      },
    },
    "client/web.ts": { animateOnWeb: () => assert.fail("Native marks should not use browser animations") },
  });
  const { RunningSpinner } = load("client/running-spinner.tsx");
  let renderer;
  const render = (kinds) =>
    act(() => {
      const list = kinds.map(([kind, size]) => mark(RunningSpinner, kind, size));
      if (renderer) renderer.update(list);
      else renderer = create(list);
    });
  render([["cat", 12], ["dog", 12], ["rabbit", 10], ["spinner", 12], ["rocket", 12]]);
  try {
    assert.deepEqual(icons(renderer), [["Cat", 12], ["Dog", 12], ["Rabbit", 10], ["Rocket", 12]]);
    const moves = renderer.root.findAllByType("AnimatedView").map((node) => node.props.style[1].transform[0]);
    const [cat, dog, rabbit, ring, rocket] = moves;
    assert.deepEqual(Object.keys(cat), ["translateY"]);
    assert.deepEqual([...cat.translateY.config.outputRange], [0, -2, 0], "a 12px animal hops 2px");
    assert.equal(dog.translateY, cat.translateY, "animals of one size share one hop");
    assert.equal(rabbit.translateY.clock, cat.translateY.clock, "every hop runs on one clock");
    assert.deepEqual(Object.keys(ring), ["rotate"]);
    assert.deepEqual([...rocket.rotate.config.outputRange], ["-12deg", "12deg", "-12deg"]);
    assert.equal(started.length, 3, "one loop each for hop, spin and wiggle");
    assert.deepEqual(started.map((loop) => loop.config.duration).sort(), [360, 520, 800]);

    render([["dog", 12]]);
    assert.equal(stopped.length, 2, "the spin and wiggle loops stop with their last mark");
    render([]);
    assert.equal(stopped.length, 3);
  } finally {
    act(() => renderer.unmount());
  }
});

test("in a browser, an animal hops and the rocket shakes with the browser's own animations", () => {
  const load = createLoader({
    "react-native": {
      Platform: { OS: "web" },
      Animated: {
        Value: class {
          interpolate() {}
        },
        loop: () => assert.fail("Web marks should not start an Animated loop"),
      },
    },
  });
  const { RunningSpinner } = load("client/running-spinner.tsx");
  const animations = [];
  const createNodeMock = () => ({
    animate(keyframes, options) {
      const animation = { keyframes, options, startTime: null, cancel() {} };
      animations.push(animation);
      return animation;
    },
  });
  let renderer;
  act(() => {
    renderer = create([mark(RunningSpinner, "cat"), mark(RunningSpinner, "rocket")], { createNodeMock });
  });
  try {
    const [cat, rocket] = animations;
    assert.deepEqual(
      [...cat.keyframes].map((frame) => frame.transform),
      ["translateY(0px)", "translateY(-2px)", "translateY(0px)"],
    );
    assert.deepEqual(
      [...rocket.keyframes].map((frame) => frame.transform),
      ["rotate(-12deg)", "rotate(12deg)", "rotate(-12deg)"],
    );
    assert.equal(cat.options.iterations, Infinity);
    assert.equal(cat.startTime, 0, "marks mounted later move in step");
    assert.equal(rocket.startTime, 0);
  } finally {
    act(() => renderer.unmount());
  }
});

test("the chosen mark shows on running rows in By project and By relation", (t) => {
  const project = ref("project", "host-a", "prj");
  const running = ref("workspace", "host-a", "w-run");
  const agent = ref("agent", "host-a", "a-run");
  const mount = (appearance, byRelation) => {
    const harness = makeHarness({
      locale: "en",
      appearance,
      projects: [{ ref: project, hostId: "host-a", displayName: "App", rootPath: "/app", iconRevision: null }],
      workspaces: [
        {
          ref: running, hostId: "host-a", project, pinnedAt: null, labels: [], background: false, branch: null,
          createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, parentAgent: null, indicator: "running",
          indicatorLabel: null, id: "w-run", projectId: "prj", projectDisplayName: "App", name: "Build",
          title: "Build", status: "running", statusEnteredAt: null, archivingAt: null, diffStat: null,
        },
      ],
      agents: [
        {
          ref: agent, hostId: "host-a", workspace: running, parentAgent: null, background: false,
          createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, title: "Build", status: "running",
          backgroundWork: { count: 0 }, requiresAttention: false, attentionReason: null,
        },
      ],
    });
    const renderer = harness.mount();
    t.after(() => harness.unmount());
    if (byRelation) {
      act(() => renderer.root.findByProps({ accessibilityLabel: "By relation", accessibilityRole: "button" }).props.onPress());
    }
    const row = renderer.root.findByProps({ accessibilityLabel: "Open Build", accessibilityRole: "button" });
    return row.findAll((node) => node.type === "Icon").map((node) => node.props.name);
  };
  for (const byRelation of [false, true]) {
    assert.ok(mount({ runningIndicator: "cat" }, byRelation).includes("Cat"), `cat, byRelation=${byRelation}`);
    assert.ok(!mount({}, byRelation).includes("Cat"), `spinner by default, byRelation=${byRelation}`);
  }
});

test("a folded project shows the chosen mark on its icon", (t) => {
  const project = ref("project", "host-a", "prj");
  const running = ref("workspace", "host-a", "w-run");
  const harness = makeHarness({
    locale: "en",
    appearance: { runningIndicator: "rabbit" },
    projects: [{ ref: project, hostId: "host-a", displayName: "App", rootPath: "/app", iconRevision: null }],
    workspaces: [
      {
        ref: running, hostId: "host-a", project, pinnedAt: null, labels: [], background: false, branch: null,
        createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, parentAgent: null, indicator: "running",
        indicatorLabel: null, id: "w-run", projectId: "prj", projectDisplayName: "App", name: "Build",
        title: "Build", status: "running", statusEnteredAt: null, archivingAt: null, diffStat: null,
      },
    ],
    collapsed: [`p:${project.key}`],
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const badge = renderer.root.findByProps({ accessibilityLabel: "Working", accessibilityRole: "text" });
  assert.deepEqual(badge.findAll((node) => node.type === "Icon").map((node) => [node.props.name, node.props.size]), [["Rabbit", 10]]);
});

test("the settings offer every mark, and the preview shows the chosen one", () => {
  const { RUNNING_INDICATORS, appearanceDocument } = createLoader()("shared/settings.ts");
  const values = appearanceDocument.schema.parse({ runningIndicator: "dog" });
  const load = createLoader({
    "@getpaseo/plugin/client": {
      useSettings: () => ({ status: "ready", revision: "r1", values, saving: false, saveError: null, save: async () => true }),
      useTranslation: () => ({ locale: "en" }),
    },
  });
  const { AppearanceSettings } = load("client/settings-screen.tsx");
  let renderer;
  act(() => {
    renderer = create(React.createElement(AppearanceSettings, { theme }));
  });
  try {
    const select = renderer.root.findByProps({ label: "Running mark" });
    assert.equal(select.props.value, "dog");
    assert.deepEqual(
      [...select.props.options].map((option) => option.value),
      [...RUNNING_INDICATORS],
    );
    assert.deepEqual([...select.props.options].map((option) => option.label), [
      "Spinning circle",
      "Hopping cat",
      "Hopping dog",
      "Hopping rabbit",
      "Shaking rocket",
    ]);
    assert.ok(icons(renderer).some(([name]) => name === "Dog"), "the preview's running row shows the dog");
  } finally {
    act(() => renderer.unmount());
  }
  assert.equal(appearanceDocument.schema.parse({}).runningIndicator, "spinner", "the circle stays the default");
});
