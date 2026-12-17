import test from "node:test";
import assert from "node:assert/strict";
import { hasSupportedStationGenre, stationGenreSearchTags } from "./station-genres.js";

test("supports the requested house and adjacent dance genres", () => {
  assert.ok(stationGenreSearchTags.includes("Chicago House"));
  assert.ok(stationGenreSearchTags.includes("Deconstructed Club"));
  assert.ok(hasSupportedStationGenre("house, deep house, vocal"));
  assert.ok(hasSupportedStationGenre("Ambient House, chillout"));
  assert.ok(hasSupportedStationGenre("D&B"));
  assert.ok(hasSupportedStationGenre("Nu-Disco"));
  assert.ok(hasSupportedStationGenre("club dance electronic house trance"));
  assert.ok(hasSupportedStationGenre("electronic future garage"));
});

test("rejects stations without an explicitly supported genre tag", () => {
  assert.equal(hasSupportedStationGenre("pop, rock, news"), false);
  assert.equal(hasSupportedStationGenre("dance, electronic, hits"), false);
  assert.equal(hasSupportedStationGenre("club dance electronic top40"), false);
  assert.equal(hasSupportedStationGenre("salsa, reggae"), false);
  assert.equal(hasSupportedStationGenre(""), false);
});
