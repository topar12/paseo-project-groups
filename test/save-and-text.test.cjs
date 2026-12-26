const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader } = require("./helpers/loader.cjs");

const load = createLoader();
const text = load("client/text.ts");
const cases = [
  ["👨‍👩‍👧‍👦", 2, "👨‍👩‍👧‍👦"],
  ["🏴󠁧󠁢󠁥󠁮󠁧󠁿x", 1, "🏴󠁧󠁢󠁥󠁮󠁧󠁿"],
  ["🇰🇷🇯🇵🇺🇸", 2, "🇰🇷🇯🇵"],
  ["👍🏽👍🏽👍🏽", 2, "👍🏽👍🏽"],
  ["❤️🚀", 1, "❤️"],
  ["1️⃣2️⃣3️⃣", 2, "1️⃣2️⃣"],
  ["a🚀🚀🚀🚀", 2, "a🚀"],
  ["가나다", 2, "가나"],
  ["", 2, ""],
];

test("emoji input keeps whole emoji", () => {
  for (const [input, count, expected] of cases) {
    assert.equal(text.firstGraphemes(input, count), expected, input);
  }
});

test("the fallback for engines without Intl.Segmenter splits the same way", () => {
  for (const [input, count, expected] of cases) {
    assert.equal(text.graphemesWithoutSegmenter(input).slice(0, count).join(""), expected, input);
  }
});

const { createSettingsSaver, stableJson, useSettingsValues } = load("client/save.ts");

/**
 * A settings document that behaves like Paseo's: a save against an old revision fails, and the
 * new revision reaches the reader a little after the save resolves, as a React render would.
 */
function documentStore(values, { afterWrite } = {}) {
  let stored = { revision: "r0", values };
  let shown = stored;
  let count = 0;
  const commit = (next) => {
    count += 1;
    stored = { revision: `r${count}`, values: next };
    const rendered = stored;
    setTimeout(() => {
      shown = rendered;
    }, 15);
  };
  return {
    read: () => ({
      status: "ready",
      revision: shown.revision,
      values: shown.values,
      async save(next, revision) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (revision !== stored.revision) return false;
        commit(next);
        afterWrite?.();
        return true;
      },
    }),
    stored: () => stored.values,
    /** Another client, such as the phone, saves the document. */
    remote: commit,
  };
}

test("two quick saves both land, in order", async () => {
  const store = documentStore({ collapsed: [] });
  const saver = createSettingsSaver(store.read);
  const first = saver.save({ collapsed: ["g:a"] });
  const second = saver.save({ collapsed: ["g:a", "g:b"] });
  assert.equal(saver.busy(), true);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(store.stored(), { collapsed: ["g:a", "g:b"] });
  assert.equal(saver.busy(), false);
});

test("a change from another client is never overwritten", async () => {
  let phoneWrote = false;
  const store = documentStore(
    { collapsed: [] },
    {
      afterWrite() {
        if (phoneWrote) return;
        phoneWrote = true;
        store.remote({ collapsed: ["from-phone"] });
      },
    },
  );
  const saver = createSettingsSaver(store.read);
  const first = saver.save({ collapsed: ["mine"] });
  const second = saver.save({ collapsed: ["mine", "next"] });
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.deepEqual(store.stored(), { collapsed: ["from-phone"] });
});

test("a document's values stay the same object until its revision changes", (t) => {
  const seen = [];
  const Reader = ({ state }) => {
    seen.push(useSettingsValues(state));
    return null;
  };
  // Like the app, which parses the stored document again on every render.
  const show = (revision, name) => React.createElement(Reader, { state: { status: "ready", revision, values: { name } } });
  let renderer;
  act(() => { renderer = create(show("r1", "a")); });
  t.after(() => act(() => renderer.unmount()));
  act(() => renderer.update(show("r1", "a")));
  act(() => renderer.update(show("r2", "b")));
  act(() => renderer.update(React.createElement(Reader, { state: { status: "loading" } })));
  assert.equal(seen[1], seen[0]);
  assert.deepEqual(seen.slice(2), [{ name: "b" }, null]);
});

test("documents compare equal whatever their key order", () => {
  assert.equal(stableJson({ b: 1, a: [{ y: 2, x: null }] }), stableJson({ a: [{ x: null, y: 2 }], b: 1 }));
  assert.notEqual(stableJson({ a: 1 }), stableJson({ a: 2 }));
});

function storeWithImmediateRemoteRender() {
  let state = { revision: "r0", values: { groups: [] } };
  const writes = [];
  return {
    writes,
    read: () => ({
      ...state,
      status: "ready",
      async save(values, revision) {
        assert.equal(revision, state.revision);
        writes.push(JSON.parse(JSON.stringify(values)));
        state = writes.length === 1
          ? { revision: "remote", values: { groups: ["local", "phone"] } }
          : { revision: "r2", values };
        return true;
      },
    }),
  };
}

test("a queued snapshot cannot overwrite a remote revision that already rendered", async () => {
  const store = storeWithImmediateRemoteRender();
  const saver = createSettingsSaver(store.read);
  const first = saver.save({ groups: ["local"] });
  const second = saver.save({ groups: ["local", "queued"] });
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.deepEqual(store.writes, [{ groups: ["local"] }]);
  assert.deepEqual(store.read().values, { groups: ["local", "phone"] });
});

test("a queued transform rebases on a rendered remote revision and skips a null change", async () => {
  const store = storeWithImmediateRemoteRender();
  const saver = createSettingsSaver(store.read);
  const first = saver.save({ groups: ["local"] });
  const second = saver.save(({ groups }) => ({ groups: [...groups, "queued"] }));
  const third = saver.save(() => null);
  assert.deepEqual(await Promise.all([first, second, third]), [true, true, true]);
  assert.deepEqual(store.writes, [{ groups: ["local"] }, { groups: ["local", "phone", "queued"] }]);
});

test("two transforms use the first write even when its revision has not rendered yet", async () => {
  const store = documentStore({ collapsed: [] });
  const saver = createSettingsSaver(store.read);
  const first = saver.save(({ collapsed }) => ({ collapsed: [...collapsed, "g:a"] }));
  const second = saver.save(({ collapsed }) => collapsed.includes("g:a") ? { collapsed: [] } : null);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(store.stored(), { collapsed: [] });
});

test("a transform retries against a new remote revision after a compare-and-save conflict", async () => {
  let shown = { revision: "r0", values: { groups: [] } };
  const saver = createSettingsSaver(() => ({
    ...shown,
    status: "ready",
    async save(values, revision) {
      if (revision === "r0") {
        shown = { revision: "remote", values: { groups: ["phone"] } };
        return false;
      }
      shown = { revision: "r2", values };
      return true;
    },
  }));
  assert.equal(await saver.save(({ groups }) => ({ groups: [...groups, "local"] })), true);
  assert.deepEqual(shown.values, { groups: ["phone", "local"] });
});

test("a local write rebased on a remote revision cannot authorize an older queued snapshot", async () => {
  let state = { revision: "r0", values: { groups: [] } };
  let writes = 0;
  const saver = createSettingsSaver(() => ({
    ...state,
    status: "ready",
    async save(values) {
      writes += 1;
      state = { revision: `local-${writes}`, values };
      return true;
    },
  }));
  const first = saver.save(({ groups }) => ({ groups: [...groups, "local"] }));
  const second = saver.save({ groups: ["local", "queued"] });
  state = { revision: "remote", values: { groups: ["phone"] } };
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.deepEqual(state.values, { groups: ["phone", "local"] });
  assert.equal(writes, 1);
});
