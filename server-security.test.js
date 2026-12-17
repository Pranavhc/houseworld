import test from "node:test";
import assert from "node:assert/strict";
import { fetchSafeUrl, isPublicIp } from "./server.js";

test("accepts only publicly routable IP addresses", () => {
  assert.equal(isPublicIp("8.8.8.8"), true);
  assert.equal(isPublicIp("127.0.0.1"), false);
  assert.equal(isPublicIp("10.0.0.1"), false);
  assert.equal(isPublicIp("169.254.169.254"), false);
  assert.equal(isPublicIp("::1"), false);
  assert.equal(isPublicIp("::ffff:127.0.0.1"), false);
});

test("rejects private stream URLs before connecting", async () => {
  await assert.rejects(
    fetchSafeUrl("http://127.0.0.1:3000"),
    /not publicly routable/,
  );
});

test("pinned public stream requests use scalar DNS lookup callbacks", async () => {
  await assert.doesNotReject(
    fetchSafeUrl("https://example.com", { method: "HEAD" }, 5000),
  );
});
