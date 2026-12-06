import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeMediaGeometry } from "../src/chat/mediaGeometry.ts";

describe("computeMediaGeometry", () => {
  it("sizes landscape image up to 480px on desktop without exceeding available width", () => {
    const g = computeMediaGeometry({
      intrinsicWidth: 1600,
      intrinsicHeight: 1000,
      availableWidth: 720,
      viewportWidth: 1440,
      mediaType: "image",
    });
    assert.equal(g.width, 480);
    assert.equal(g.height, 300);
    assert.ok(Math.abs(g.aspectRatio - 1.6) < 0.02);
  });

  it("caps portrait image height at 480px on desktop while preserving aspect ratio", () => {
    const g = computeMediaGeometry({
      intrinsicWidth: 1000,
      intrinsicHeight: 1600,
      availableWidth: 720,
      viewportWidth: 1440,
      mediaType: "image",
    });
    assert.equal(g.height, 480);
    assert.equal(g.width, 300);
  });

  it("never upscales small intrinsic images", () => {
    const g = computeMediaGeometry({
      intrinsicWidth: 280,
      intrinsicHeight: 200,
      availableWidth: 720,
      viewportWidth: 1440,
      mediaType: "image",
    });
    assert.equal(g.width, 280);
    assert.equal(g.height, 200);
  });

  it("sizes mobile images to ~86% of viewport without horizontal overflow", () => {
    const g = computeMediaGeometry({
      intrinsicWidth: 1600,
      intrinsicHeight: 900,
      availableWidth: 360,
      viewportWidth: 390,
      mediaType: "image",
    });
    assert.equal(g.width, Math.round(390 * 0.86));
    assert.ok(g.width <= 360);
    assert.equal(g.height, Math.round((Math.round(390 * 0.86) * 900) / 1600));
  });

  it("sizes video bubbles cleanly at 16:9 up to 480px on desktop", () => {
    const g = computeMediaGeometry({
      intrinsicWidth: 1920,
      intrinsicHeight: 1080,
      availableWidth: 720,
      viewportWidth: 1920,
      mediaType: "video",
    });
    assert.equal(g.width, 480);
    assert.equal(g.height, 270);
  });
});
