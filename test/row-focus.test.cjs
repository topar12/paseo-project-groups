const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { flattenStyle, makeHarness, ref } = require("./helpers/loader.cjs");

/** Which buttons a row has, so that Tab stops only on buttons that can be seen. */
const api = ref("project", "host-a", "api");
const plan = ref("workspace", "host-a", "plan");
const planner = ref("agent", "host-a", "planner");
const at = "2026-01-01T10:00:00Z";

function mount(t, options = {}) {
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: api, hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null }],
    groups: [{ id: "g1", name: "Work", projects: [api.key] }],
    workspaces: [{
      ref: plan, hostId: "host-a", id: "plan", name: "Plan", title: "Plan", project: api, projectId: "api",
      projectDisplayName: "Api", status: "done", indicator: "done", indicatorLabel: null, statusEnteredAt: null,
      pinnedAt: null, labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at,
      parentAgent: null, archivingAt: null, diffStat: null, kind: "local",
    }],
    agents: [{
      ref: planner, hostId: "host-a", id: "planner", workspace: plan, workspaceId: "plan", parentAgent: null,
      status: "idle", background: false, createdAt: at, title: "Plan", requiresAttention: false, attentionReason: null,
    }],
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const labelled = (label) => root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
  return (label) => {
    const row = labelled(label);
    return {
      root,
      button: labelled,
      /** Each of the row's buttons, with a "?" while it is there but cannot be seen. */
      buttons: () =>
        labelled(label).findAll((node) => node.type?.name === "ActionButton").map((node) => {
          for (let at = node.parent; at; at = at.parent) if (at.props.style?.opacity === 0) return `${node.props.icon}?`;
          return node.props.icon;
        }),
      hover: (over) => act(() => (over ? labelled(label).props.onHoverIn() : labelled(label).props.onHoverOut())),
      /** `ring`: the browser shows a focus ring, so the keyboard moved the focus. */
      focus: (target = element(), ring = true) =>
        act(() => row.parent.props.onFocus({ target: { ...target, matches: (selector) => ring && selector === ":focus-visible" } })),
      /** Focus goes from inside the row to `next`. */
      blur: (next, inside = []) =>
        act(() => row.parent.props.onBlur({
          target: element(), relatedTarget: next, currentTarget: { contains: (other) => inside.includes(other) },
        })),
    };
  };
}

/** The little of a page element that a row looks at. */
const element = ({ dialog = false } = {}) => ({
  closest: (selector) => (dialog && selector === '[aria-modal="true"]' ? {} : null),
  ownerDocument: { activeElement: null },
});

const ROWS = [
  ["project", "Collapse Work", ["Plus", "Ellipsis"]],
  ["project", "Collapse Api", ["Plus", "Ellipsis"]],
  ["project", "Open Plan", ["Archive", "Ellipsis"]],
  ["relation", "Open Plan", ["Archive"]],
];

for (const [mode, label, all] of ROWS) {
  const row = (t) => mount(t, { mode })(label);
  const unseen = all.map((icon) => `${icon}?`);

  test(`${label} (${mode}): the buttons are there for the pointer and for keyboard focus only`, (t) => {
    const { buttons, hover, focus, blur } = row(t);
    assert.deepEqual(buttons(), []);
    hover(true);
    assert.deepEqual(buttons(), all);
    hover(false);
    assert.deepEqual(buttons(), []);

    focus();
    assert.deepEqual(buttons(), all);
    const own = element();
    blur(own, [own]);
    assert.deepEqual(buttons(), all, "Tab from the row to one of its buttons");
    blur(element());
    assert.deepEqual(buttons(), [], "Tab to the next row");
  });

  test(`${label} (${mode}): a dialog can give focus back to the button that opened it`, (t) => {
    const { buttons, hover, focus, blur } = row(t);
    // A click focuses the button, the dialog covers the row and takes the focus.
    hover(true);
    focus(element(), false);
    hover(false);
    assert.deepEqual(buttons(), unseen);
    blur(element({ dialog: true }));
    assert.deepEqual(buttons(), unseen);
    // Closed with Escape: the browser shows the focus ring, so the buttons show too.
    focus();
    assert.deepEqual(buttons(), all);
    blur(element({ dialog: true }));
    assert.deepEqual(buttons(), unseen);
    blur(element());
    assert.deepEqual(buttons(), []);
  });
}

test("a renamed row does not go on showing its buttons", (t) => {
  const { root, button, buttons, hover, focus } = mount(t)("Collapse Work");
  hover(true);
  focus();
  act(() => button("Actions for Work").props.onPress());
  act(() => button("Rename").props.onPress());
  act(() => root.findByProps({ accessibilityLabel: "Group name" }).props.onKeyPress({ nativeEvent: { key: "Escape" } }));
  assert.deepEqual(buttons(), []);
});

test("rows show their buttons all the time where nothing can hover", (t) => {
  const { buttons } = mount(t, { compact: true })("Collapse Work");
  assert.deepEqual(buttons(), ["Plus", "Ellipsis"]);
});

for (const [mode, groups, label] of [["project", undefined, "Collapse Work"], ["project", [], "Collapse Ungrouped"], ["status", undefined, "Collapse Done"]]) {
  test(`${label} (${mode}): the outline for keyboard focus is inside the heading, which reaches the edge of the list`, (t) => {
    const { button } = mount(t, groups ? { mode, groups } : { mode })(label);
    // The app draws an outline of 2 px. The list cuts what passes its edge.
    assert.ok(flattenStyle(button(label).props.style).outlineOffset <= -2);
  });
}
