import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("globe runtime and borders are loaded from local assets", async () => {
  const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("./public/app.js", import.meta.url), "utf8");

  assert.match(html, /src="\/vendor\/three\.min\.js"/);
  assert.match(html, /src="\/vendor\/globe\.gl\.min\.js"/);
  assert.match(app, /fetch\("\/vendor\/countries-110m\.json"\)/);
  assert.doesNotMatch(html, /https:\/\/(?:cdnjs|cdn\.jsdelivr|unpkg)/);
});
