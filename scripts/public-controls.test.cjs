const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const site = process.env.PUBLIC_SITE || "../homelab-site";
const snapshot = fs.readFileSync(path.join(site, "snapshot.json"), "utf8");
const shim = fs.readFileSync(path.join(site, "readonly-shim.js"), "utf8");

function loadShim() {
  const requests = [];
  const window = {
    fetch: async (url) => {
      requests.push(url);
      assert.equal(url, "./snapshot.json");
      return new Response(snapshot);
    },
  };
  const navigator = {};
  vm.runInNewContext(shim, {
    window,
    navigator,
    document: { addEventListener() {}, querySelector() {} },
    location: new URL("https://portfolio.example/homelab-dashboard/"),
    URL,
    Response,
  });
  return { window, navigator, requests };
}

test("status is served from the snapshot", async () => {
  const { window, requests } = loadShim();
  const response = await window.fetch("./api/v1/status");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, "public");
  assert.deepEqual(requests, ["./snapshot.json"]);
});

test("private action requests and cross-origin requests stop before network access", async () => {
  const { window, navigator, requests } = loadShim();
  for (const action of ["machine/sleep", "machine/wake", "machine/install-updates", "phone/pair-wake"]) {
    const response = await window.fetch("./api/v1/actions/" + action, { method: "POST" });
    assert.equal(response.status, 403);
    const { error } = await response.json();
    assert.equal(error.code, "read_only");
    assert.match(error.message, /don't have permission/);
  }
  const lookup = await window.fetch("./api/v1/actions/example");
  assert.equal(lookup.status, 404);
  await assert.rejects(window.fetch("https://private.example/api/v1/status"), /read-only/);
  await assert.rejects(navigator.serviceWorker.register(), /disabled/);
  assert.deepEqual(requests, []);
});
