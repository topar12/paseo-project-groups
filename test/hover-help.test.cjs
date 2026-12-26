const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, fills, flattenStyle, hoverRows, makeHarness, theme } = require("./helpers/loader.cjs");

/** What the pointer shows: the browser's tooltip, and that a button or a menu row can be pressed. */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const beta = ref("project", "host-b", "prj-beta");

function mount(t, options = {}) {
  const harness = makeHarness({
    locale: "en",
    projects: [
      { ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null },
      { ref: beta, hostId: "host-b", displayName: "Beta", rootPath: "/beta", iconRevision: null },
    ],
    groups: [{ id: "g1", name: "Work", projects: [alpha.key, beta.key] }],
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  return { root, button };
}

/** An element as the browser has it: `parents` are the ones around it, nearest first. */
function element({ label, dir, text = "", wide = 0, tall = 0, parents = [] }) {
  const attributes = { ...(label ? { "aria-label": label } : {}), ...(dir ? { dir } : {}) };
  const self = {
    textContent: text,
    clientWidth: 100, scrollWidth: 100 + wide, clientHeight: 16, scrollHeight: 16 + tall,
    getAttribute: (name) => attributes[name] ?? null,
    setAttribute: (name, value) => { attributes[name] = value; },
    removeAttribute: (name) => { delete attributes[name]; },
    closest: (selector) => {
      const [, name, value] = selector.match(/^\[([a-z-]+)(?:="(.+)")?\]$/);
      return [self, ...parents].find((node) => {
        const found = node.getAttribute(name);
        return found !== null && (value === undefined || found === value);
      }) ?? null;
    },
  };
  return self;
}

/** Moves the pointer over an element of a view that has tooltips. */
function hover(target, OS = "web") {
  const { addTooltips } = createLoader({ "react-native": { Platform: { OS } } })("client/web.ts");
  let over = null;
  addTooltips({ addEventListener: (type, listener) => { if (type === "pointerover") over = listener; } });
  over?.({ target });
  return target;
}

test("a button that shows an icon or a number says in a tooltip what it does", () => {
  for (const [label, text] of [["New group", ""], ["2 child agents", "2"], ["Hide subagents in Task (12)", "12"]]) {
    const button = element({ label, text });
    hover(element({ parents: [button] }));
    assert.equal(button.getAttribute("title"), label);
  }
});

test("a name that is cut short is whole in its tooltip, and one that fits has none", () => {
  const row = element({ label: "Open Launch checkout, Working", text: "Launch checkout+12" });
  const name = (more) => element({ dir: "auto", text: "Launch checkout", parents: [row], ...more });
  assert.equal(hover(name({ wide: 20 })).getAttribute("title"), "Launch checkout");
  // The last line of a name that may take two.
  assert.equal(hover(name({ tall: 16 })).getAttribute("title"), "Launch checkout");
  for (const fits of [{}, { wide: 1 }, { tall: 2 }]) {
    const text = name(fits);
    text.setAttribute("title", "Launch checkout");
    assert.equal(hover(text).getAttribute("title"), null, "a tooltip from a narrower sidebar goes away");
  }
  assert.equal(row.getAttribute("title"), null, "the row does not repeat the name it shows");
});

test("the phone and tablet apps set no tooltips", () => {
  const button = element({ label: "New group" });
  assert.equal(hover(button, "ios").getAttribute("title"), null);
});

test("the toolbar's buttons and view names react to the pointer", (t) => {
  const { button } = mount(t);
  for (const label of ["New group", "Collapse all", "Display preferences"]) {
    const look = () => ({
      background: button(label).props.style({ pressed: false }).backgroundColor,
      icon: button(label).find((node) => node.type === "Icon").props.color,
    });
    assert.deepEqual(look(), { background: undefined, icon: theme.colors.foregroundMuted });
    act(() => button(label).props.onHoverIn());
    assert.deepEqual(look(), { background: fills.open, icon: theme.colors.foreground });
    act(() => button(label).props.onHoverOut());
    assert.deepEqual(look(), { background: undefined, icon: theme.colors.foregroundMuted });
  }
  const color = (label) => flattenStyle(button(label).findByType("Text").props.style).color;
  assert.equal(color("By status"), theme.colors.foregroundMuted);
  act(() => button("By status").props.onHoverIn());
  assert.equal(color("By status"), theme.colors.foreground);
  act(() => button("By status").props.onHoverOut());
  assert.equal(color("By status"), theme.colors.foregroundMuted);
});

test("a dialog's menu rows react to the pointer, except the ones that cannot be pressed", async (t) => {
  const { root, button } = mount(t);
  hoverRows(root);
  await act(async () => button("Actions for Beta").props.onPress());
  const background = (label, hovered) => button(label).props.style({ pressed: false, hovered }).backgroundColor;
  assert.equal(background("Copy path", false), undefined);
  assert.equal(background("Copy path", true), theme.colors.surface2);
  // The plugin runs on the other host, which cannot rename this project.
  assert.ok(button("Rename").props.disabled);
  assert.equal(background("Rename", true), undefined);
});
