import assert from "node:assert/strict";
import test from "node:test";
import { controlShards } from "../../scripts/public-qa/control-shards.mjs";
import { pointers, routes, themes, tiers } from "../../scripts/public-qa/matrix.mjs";

const pages = routes.flatMap((route, index) =>
  themes.flatMap((theme) =>
    pointers.map((input) => ({
      index,
      theme,
      input,
      title: `Controls ${index + 1} ${route} ${theme} ${input}`,
    })),
  ),
);
const methods = [...pointers, "keyboard"];
const fixtures = [
  "Independent destination register",
  ...themes.flatMap((theme) =>
    methods.map((method) => `Support request fixture ${theme} ${method}`),
  ),
  ...themes.flatMap((theme) =>
    tiers.flatMap((tier) =>
      ["direct", "resume"].flatMap((flow) =>
        methods.map((method) => `Account fixture ${theme} ${tier} ${flow} ${method}`),
      ),
    ),
  ),
].map((title) => ({ title }));

test("All 243 original tests survive Playwright's contiguous four-way partition", () => {
  const shards = controlShards(pages, fixtures);
  const ordered = shards.flat();
  assert.equal(ordered.length, 243);
  assert.equal(new Set(ordered.map(({ title }) => title)).size, 243);
  assert.deepEqual(new Set(ordered), new Set([...pages, ...fixtures]));
  assert.equal(ordered[0], fixtures[0]);
  assert.deepEqual(
    shards.map((s) => s.length),
    [61, 61, 61, 60],
  );
  for (const shard of shards) {
    const controls = shard.filter((row) => "index" in row);
    assert.deepEqual(
      controls.map(({ index }) => routes[index]),
      routes,
    );
    for (const input of pointers)
      assert.equal(controls.filter((row) => row.input === input).length, 25);
    for (const theme of themes)
      assert.equal(controls.filter((row) => row.theme === theme).length, 25);
    for (const input of pointers)
      for (const theme of themes) {
        const count = controls.filter((row) => row.input === input && row.theme === theme).length;
        assert.ok(count === 12 || count === 13);
      }
    for (const route of ["/contact-support", "/help", "/overview"])
      assert.equal(controls.filter((row) => routes[row.index] === route).length, 1);
    assert.notEqual(controls[0].input, controls[1].input);
    assert.equal(shard.filter((row) => row.title.startsWith("Account fixture ")).length, 9);
  }
});

test("An incomplete or duplicated list cannot silently redistribute page coverage", () => {
  assert.throws(() => controlShards(pages.slice(1), fixtures));
  assert.throws(() => controlShards(pages, fixtures.slice(1)));
  assert.throws(() => controlShards(pages.with(0, pages[1]), fixtures));
  assert.throws(() => controlShards(pages.with(0, { ...pages[0], input: "unknown" }), fixtures));
});
