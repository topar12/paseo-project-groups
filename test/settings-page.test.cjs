const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, textOf, theme } = require("./helpers/loader.cjs");

function settingsPage(t, initial = {}, fontSize) {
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
      theme: { ...theme, fontSize }, layout: { compact: false, platform: "web" },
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

test("Order and behavior lets subagents open as tabs, and a reset turns the side panel back on", async (t) => {
  const open = (initial) => {
    const page = settingsPage(t, initial);
    act(() => page.root.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Order and behavior" }).props.onPress());
    const places = page.root.findByProps({ accessibilityRole: "radiogroup", accessibilityLabel: "Open in" })
      .findAllByProps({ accessibilityRole: "radio" });
    const chosen = () => places.filter((place) => place.props["aria-checked"]).map((place) => place.props.accessibilityLabel);
    return { ...page, chosen };
  };
  const { chosen, press, saves } = open({ language: "en" });
  assert.deepEqual(chosen(), ["Side panel"]);
  await press("Tab");
  assert.equal(saves.at(-1).openSubagentsInSidePanel, false);

  const reopened = open(saves.at(-1));
  assert.deepEqual(reopened.chosen(), ["Tab"]);
  await act(async () => reopened.root.findByType("SettingsAction").props.onPress());
  await reopened.press("Reset");
  assert.equal(reopened.saves.at(-1).openSubagentsInSidePanel, true);
});

test("Order and behavior saves a per-project limit and restores it when settings reopen", async (t) => {
  const open = (initial) => {
    const { root, saves } = settingsPage(t, initial);
    act(() => root.findByProps({ accessibilityRole: "tab", accessibilityLabel: "Order and behavior" }).props.onPress());
    const select = root.findByProps({ label: "Workspaces shown per project" });
    return { select, saves };
  };
  const { select, saves } = open({ language: "en", workspaceSort: "manual" });
  assert.equal(select.props.value, "all");
  assert.equal(select.props.hint, undefined, "all needs no explanation");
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
  const auto = open(all.saves[0]).select.props;
  assert.equal(auto.value, "auto");
  assert.match(auto.hint, /first 7/);
});

test("each status and the lines keep their own color, and picking one saves only that one", async (t) => {
  const { root, press, saves, load } = settingsPage(t, { runningColor: "#0090FF" });
  const { DEFAULT_APPEARANCE } = load("client/look.tsx");
  await press("Colors and icons");
  const rows = () => root.findAll((node) => node.type === "Pressable" && node.props["aria-expanded"] !== undefined && node.props.accessibilityLabel.includes(", "));
  const names = () => rows().map((row) => row.props.accessibilityLabel);
  const opened = () => rows().filter((row) => row.props["aria-expanded"]).map((row) => row.props.accessibilityLabel);
  const palettes = () => root.findAllByProps({ accessibilityLabel: "Pink" }).filter((node) => node.type === "Pressable").length;
  assert.deepEqual(names(), ["Working, Blue", "Needs input, Default color", "Failed, Default color", "Ready to review, Default color", "Lines, By parent"]);
  assert.deepEqual([opened(), palettes()], [[], 0]);
  const keys = ["runningColor", "needsInputColor", "failedColor", "attentionColor", "relationColor"];
  let expected = { ...DEFAULT_APPEARANCE, runningColor: "#0090FF" };
  for (const [index, key] of keys.entries()) {
    await press(names()[index]);
    assert.deepEqual([opened(), palettes()], [[names()[index]], 1], "one palette at a time");
    await press("Pink");
    assert.match(names()[index], /, Pink$/);
    expected = { ...expected, [key]: "#D6409F" };
    assert.deepEqual({ ...saves.at(-1) }, expected);
  }
  assert.equal(saves.length, keys.length, "opening a row saves nothing");
  await press("Lines, Pink");
  assert.equal(palettes(), 0, "a second press closes it");
});

test("the title size of By status has a preview, and hides with that view", async (t) => {
  const choice = (root) => root.findAllByProps({ accessibilityRole: "radiogroup", accessibilityLabel: "Title size in By status" })[0];
  const { root, press, saves, load } = settingsPage(t);
  const { StatusTitle } = load("client/rows.tsx");
  const sizes = () => root.findAllByType(StatusTitle).map((title) => flattenStyle(title.findAllByType("Text")[0].props.style).fontSize);
  await press("Size and spacing");
  await press("By status");
  const before = sizes();
  assert.equal(before.length, 4);
  await act(async () => choice(root).findByProps({ accessibilityLabel: "Extra large" }).props.onPress());
  assert.equal(saves.at(-1).statusTitleSize, "xlarge");
  assert.deepEqual(sizes(), before.map((size) => size + 4));

  const hidden = settingsPage(t, { showStatusView: false });
  await hidden.press("Size and spacing");
  assert.equal(choice(hidden.root), undefined);
  assert.equal(hidden.root.findAllByProps({ accessibilityLabel: "By status" }).length, 0);
});

test("a change brings up the sample that shows it, and other changes leave the sample alone", async (t) => {
  const { root, press, load } = settingsPage(t);
  const { StatusTitle } = load("client/rows.tsx");
  const sample = () => (root.findAllByType(StatusTitle).length ? "status" : "project");
  const pick = (label, option) => act(async () =>
    root.findByProps({ accessibilityRole: "radiogroup", accessibilityLabel: label }).findByProps({ accessibilityLabel: option }).props.onPress());
  assert.equal(sample(), "project");
  await press("Size and spacing");
  await pick("Title size in By status", "Large");
  assert.equal(sample(), "status");
  await pick("Row spacing", "Compact");
  assert.equal(sample(), "status", "both samples show the row height");
  await pick("Space between groups", "Large");
  assert.equal(sample(), "project");
});

test("every appearance setting can be changed on the page", async (t) => {
  const { appearanceDocument } = createLoader()("shared/settings.ts");
  const defaults = appearanceDocument.schema.parse({});
  const changed = new Set();
  const tabs = ["What to show", "Colors and icons", "Size and spacing", "Order and behavior"];
  // A page for every control, so each starts from the defaults.
  const open = async (tab) => {
    const page = settingsPage(t, {}, { base: 16, sm: 14 });
    await page.press(tab);
    const section = (node) => (node ? node.props.title === "Preview" || section(node.parent) : false);
    const all = (test) => page.root.findAll((node) => typeof node.type === "string" && test(node) && !section(node));
    return {
      ...page,
      controls: [
        ...all((node) => node.type === "SettingsSwitch").map((node) => () => node.props.onValueChange(!node.props.value)),
        ...all((node) => node.type === "SettingsSelect").flatMap((node) => Array.from(node.props.options, ({ value }) => () => node.props.onValueChange(value))),
        ...all((node) => node.props.accessibilityRole === "radio").map((node) => () => node.props.onPress()),
      ],
      rows: all((node) => node.type === "Pressable" && node.props["aria-expanded"] !== undefined).map((node) => node.props.accessibilityLabel),
    };
  };
  const note = ({ saves }) => {
    for (const saved of saves) for (const key of Object.keys(saved)) if (saved[key] !== defaults[key]) changed.add(key);
  };
  for (const tab of tabs) {
    const { controls, rows } = await open(tab);
    for (const index of controls.keys()) {
      const page = await open(tab);
      await act(async () => page.controls[index]());
      note(page);
    }
    for (const row of rows) {
      const page = await open(tab);
      await page.press(row);
      await page.press("Pink");
      note(page);
    }
  }
  // Replaced by `rowTrailing`.
  const expected = Object.keys(defaults).filter((key) => key !== "showDiffStats");
  assert.deepEqual(expected.filter((key) => !changed.has(key)), []);
});

test("devices that saved settings before statuses had colors keep the colors they show", () => {
  const { schema } = createLoader()("shared/settings.ts").appearanceDocument;
  const { runningColor, needsInputColor, failedColor, attentionColor, statusTitleSize } = schema.parse({ runningColor: "#D6409F" });
  assert.deepEqual({ runningColor, needsInputColor, failedColor, attentionColor, statusTitleSize },
    { runningColor: "#D6409F", needsInputColor: null, failedColor: null, attentionColor: null, statusTitleSize: "normal" });
  assert.throws(() => schema.parse({ failedColor: "red" }));
});
