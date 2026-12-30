const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, textOf, theme } = require("./helpers/loader.cjs");

function settingsPage(t, initial = {}) {
  const values = createLoader()("shared/settings.ts").appearanceDocument.schema.parse(initial);
  const saves = [];
  const load = createLoader({
    "@getpaseo/plugin/client": {
      useSettings: () => ({
        status: "ready", revision: "r1", values, saving: false, saveError: null,
        save: async (next) => { saves.push(next); return true; },
      }),
    },
  });
  let renderer;
  act(() => {
    renderer = create(React.createElement(load("client/settings-screen.tsx").AppearanceSettings, {
      theme, layout: { compact: false, platform: "web" },
    }));
  });
  t.after(() => act(() => renderer.unmount()));
  const { root } = renderer;
  const press = (label) => act(async () => root.findByProps({ accessibilityLabel: label }).props.onPress());
  return { root, press, saves, load };
}

test("the preview puts a host's tag right after the project's name, as the sidebar does", (t) => {
  const { root, load } = settingsPage(t);
  const { HostTag } = load("client/rows.tsx");
  for (const [name, host] of [["my-app", "Mac"], ["api-server", "Linux"]]) {
    const tag = root.findAllByType(HostTag).find((node) => node.props.label === host);
    const text = tag.parent.findAll((node) => node.type === "Text" && textOf(node) === name)[0];
    // A name that fills the row pushes the tag to the far edge.
    assert.equal(flattenStyle(text.props.style).flex, undefined, name);
    assert.equal(flattenStyle(text.props.style).flexShrink, 1, name);
  }
});

test("a reset of the appearance asks first and keeps the language", async (t) => {
  const { root, press, saves, load } = settingsPage(t, { textSize: 15, relationWidth: 3, workspaceLimit: "auto", language: "en" });
  const { DEFAULT_APPEARANCE } = load("client/look.tsx");
  const ask = () => act(async () => root.findByType("SettingsAction").props.onPress());
  const dialogs = () => root.findAll((node) => node.props.title && node.props.onOpenChange).map((node) => node.props.title);

  await ask();
  assert.deepEqual(dialogs(), ["Reset appearance to defaults?"]);
  assert.deepEqual(saves, []);
  await press("Cancel");
  assert.deepEqual([dialogs(), saves], [[], []]);

  await ask();
  await press("Reset");
  assert.deepEqual(dialogs(), []);
  assert.deepEqual(saves.map((saved) => ({ ...saved })), [{ ...DEFAULT_APPEARANCE, language: "en" }]);
});

test("the other views have their own switches on the settings page", async (t) => {
  const { root, saves } = settingsPage(t, { language: "en" });
  act(() => root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "Appearance")[0].props.onPress());
  for (const [label, key] of [["By relation", "showRelationView"], ["By status", "showStatusView"]]) {
    const row = root.findAllByType("SettingsSwitch").find((node) => node.props.label === label);
    assert.equal(row.props.value, true, label);
    await act(async () => row.props.onValueChange(false));
    assert.equal(saves.at(-1)[key], false, label);
  }
});

test("subagents open in the side panel by default, also on devices that saved settings before it was a choice", () => {
  const load = createLoader();
  const { schema } = load("shared/settings.ts").appearanceDocument;
  const { lookFrom } = load("client/look.tsx");
  assert.equal(schema.parse({}).openSubagentsInSidePanel, true);
  for (const openSubagentsInSidePanel of [true, false]) {
    assert.equal(lookFrom(schema.parse({ openSubagentsInSidePanel })).openSubagentsInSidePanel, openSubagentsInSidePanel);
  }
});

test("Workspaces has a switch to open subagents as tabs, and a reset turns the side panel back on", async (t) => {
  const open = (initial) => {
    const page = settingsPage(t, initial);
    act(() => page.root.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Workspaces" }).props.onPress());
    const row = page.root.findAllByType("SettingsSwitch").find((node) => node.props.label === "Open subagents in the side panel");
    assert.ok(row, "the switch is on the Workspaces tab");
    return { ...page, row };
  };
  const { row, saves } = open({ language: "en" });
  assert.equal(row.props.value, true);
  await act(async () => row.props.onValueChange(false));
  assert.equal(saves.at(-1).openSubagentsInSidePanel, false);

  const reopened = open(saves.at(-1));
  assert.equal(reopened.row.props.value, false);
  await act(async () => reopened.root.findByType("SettingsAction").props.onPress());
  await reopened.press("Reset");
  assert.equal(reopened.saves.at(-1).openSubagentsInSidePanel, true);
});

test("Workspaces saves a per-project limit and restores it when settings reopen", async (t) => {
  const open = (initial) => {
    const { root, saves } = settingsPage(t, initial);
    act(() => root.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Workspaces" }).props.onPress());
    const select = root.findByProps({ label: "Workspaces shown by default per project" });
    return { select, saves };
  };
  const { select, saves } = open({ language: "en", workspaceSort: "manual" });
  assert.equal(select.props.value, "all");
  assert.match(select.props.hint, /first 7/);
  const choices = (row) => Array.from(row.props.options, (option) => option.value);
  const offered = ["auto", "3", "5", "7", "10", "20", "all"];
  assert.deepEqual(choices(select), offered);
  const legacy = open({ language: "en", workspaceLimit: "4" });
  assert.equal(legacy.select.props.value, "4");
  assert.deepEqual(choices(legacy.select), ["4", ...offered]);

  const choose = (row, value) => act(async () => row.props.onValueChange(
    row.props.options.find((option) => option.value === value).value,
  ));
  await choose(select, "3");
  assert.equal(saves[0].workspaceSort, "manual");
  const reopened = open(saves[0]);
  assert.equal(reopened.select.props.value, "3");
  await choose(reopened.select, "all");
  const all = open(reopened.saves[0]);
  assert.equal(all.select.props.value, "all");
  await choose(all.select, "auto");
  assert.equal(open(all.saves[0]).select.props.value, "auto");
});

test("each status keeps its own color, and picking one saves only that one", async (t) => {
  const { root, press, saves, load } = settingsPage(t, { runningColor: "#0090FF" });
  const { DEFAULT_APPEARANCE } = load("client/look.tsx");
  const chips = () => root.findByProps({ accessibilityRole: "radiogroup", accessibilityLabel: "Status colors" })
    .findAllByProps({ accessibilityRole: "radio" });
  const chosen = () => chips().filter((chip) => chip.props["aria-checked"]).map((chip) => chip.props.accessibilityLabel);
  assert.deepEqual(chips().map((chip) => chip.props.accessibilityLabel), ["Working", "Needs input", "Failed", "Ready to review"]);
  assert.deepEqual(chosen(), ["Working"]);
  const picks = [["Needs input", "needsInputColor"], ["Failed", "failedColor"], ["Ready to review", "attentionColor"], ["Working", "runningColor"]];
  let expected = { ...DEFAULT_APPEARANCE, runningColor: "#0090FF" };
  for (const [status, key] of picks) {
    await act(async () => chips().find((chip) => chip.props.accessibilityLabel === status).props.onPress());
    assert.deepEqual(chosen(), [status]);
    await press("Pink");
    expected = { ...expected, [key]: "#D6409F" };
    assert.deepEqual({ ...saves.at(-1) }, expected);
  }
  assert.equal(saves.length, picks.length, "choosing a status saves nothing");
});

test("the title size of By status has a preview, and hides with that view", async (t) => {
  const select = (root) => root.findAllByType("SettingsSelect").find((node) => node.props.label === "Title size in By status");
  const { root, saves, load } = settingsPage(t);
  const { StatusTitle } = load("client/rows.tsx");
  const sizes = () => root.findAllByType(StatusTitle).map((title) => flattenStyle(title.findAllByType("Text")[0].props.style).fontSize);
  const before = sizes();
  assert.equal(before.length, 4);
  await act(async () => select(root).props.onValueChange("xlarge"));
  assert.equal(saves.at(-1).statusTitleSize, "xlarge");
  assert.deepEqual(sizes(), before.map((size) => size + 4));

  const hidden = settingsPage(t, { showStatusView: false });
  assert.equal(select(hidden.root), undefined);
  assert.equal(hidden.root.findAllByType(hidden.load("client/rows.tsx").StatusTitle).length, 0);
});

test("devices that saved settings before statuses had colors keep the colors they show", () => {
  const { schema } = createLoader()("shared/settings.ts").appearanceDocument;
  const { runningColor, needsInputColor, failedColor, attentionColor, statusTitleSize } = schema.parse({ runningColor: "#D6409F" });
  assert.deepEqual({ runningColor, needsInputColor, failedColor, attentionColor, statusTitleSize },
    { runningColor: "#D6409F", needsInputColor: null, failedColor: null, attentionColor: null, statusTitleSize: "normal" });
  assert.throws(() => schema.parse({ failedColor: "red" }));
});
