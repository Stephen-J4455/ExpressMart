import test from "node:test";
import assert from "node:assert/strict";
import {
  createFeedVisibility,
  mixProductVideos,
} from "../src/utils/homeFeed.js";
import {
  dimensionSuffix,
  isProductPreview,
  loadedImageRatio,
  productAspectRatio,
} from "../src/utils/productPreview.js";

test("large feed preserves listing order and spaces videos without reshuffling", () => {
  const products = Array.from({ length: 500 }, (_, id) => ({
    id,
    video_url: id % 3 === 0 ? "clip" : null,
    video_hls_url: id % 5 === 0 ? "hls" : null,
  }));
  const mixed = mixProductVideos(products);
  assert.deepEqual(
    mixed.filter((row) => !row.__type),
    products,
  );
  assert.deepEqual(
    mixed.filter((row) => row.__type).map((row) => row.product),
    products.filter((row) => row.video_url || row.video_hls_url),
  );
  const first = mixProductVideos(products.slice(0, 24));
  assert.deepEqual(first.slice(0, -2), mixed.slice(0, first.length - 2));
  assert.equal(new Set(mixed.map((row) => String(row.id))).size, mixed.length);
});

test("image loading is confined to the nearby window", () => {
  const feed = createFeedVisibility();
  const seen = [];
  const stop = feed.subscribe(13, () => seen.push(13));
  const scroll = (index) =>
    feed.pairs[0].onViewableItemsChanged({ viewableItems: [{ index }] });
  scroll(9);
  assert.deepEqual(seen, []);
  scroll(10);
  scroll(11);
  assert.deepEqual(seen, [13]);
  stop();
  scroll(400);
  assert.equal(feed.nearby(13), false);
  assert.equal(feed.nearby(399), true);
  scroll(10);
  assert.deepEqual(seen, [13]);
});

test("fast swipes skip video and switching panes cancels pending playback", async () => {
  const feed = createFeedVisibility();
  const video = feed.pairs[1];
  assert.equal(video.viewabilityConfig.itemVisiblePercentThreshold, 60);
  const show = (...ids) =>
    video.onViewableItemsChanged({
      viewableItems: ids.map((id) => ({
        item: { __type: "product_video", id },
      })),
    });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 210));
  feed.allowPlayback(true);
  show("a");
  show("b", "c");
  assert.equal(feed.playing("b"), false);
  await settle();
  assert.equal(feed.playing("a"), false);
  assert.equal(feed.playing("b"), true);
  assert.equal(feed.playing("c"), false);
  show("c");
  assert.equal(feed.playing("b"), false);
  feed.allowPlayback(false);
  await settle();
  assert.equal(feed.playing("c"), false);
  feed.allowPlayback(true);
  await settle();
  assert.equal(feed.playing("c"), true);
  show();
  assert.equal(feed.playing("c"), false);
});

test("seller cover and preview URLs reserve the original shape", () => {
  const cover =
    "https://example.org/key" + dimensionSuffix(1600, 1200) + ".jpg";
  const preview =
    "https://example.org/key-preview" + dimensionSuffix(800, 600) + ".jpg?v=1";
  assert.equal(isProductPreview(cover), false);
  assert.equal(isProductPreview(preview), true);
  assert.equal(productAspectRatio(cover), 4 / 3);
  assert.equal(productAspectRatio(preview), productAspectRatio(cover));
  assert.equal(productAspectRatio("old.jpg"), 1);
  assert.equal(productAspectRatio("bad-size-4x0.jpg"), 1);
});

test("momentum prevents playback even when a slow frame outlasts dwell time", async () => {
  const feed = createFeedVisibility();
  feed.allowPlayback(true);
  feed.beginScroll();
  feed.pairs[1].onViewableItemsChanged({
    viewableItems: [{ item: { __type: "product_video", id: "clip" } }],
  });
  await new Promise((resolve) => setTimeout(resolve, 210));
  assert.equal(feed.playing("clip"), false);
  feed.endScroll();
  await new Promise((resolve) => setTimeout(resolve, 210));
  assert.equal(feed.playing("clip"), true);
  feed.allowPlayback(false);
});

test("full-width feed photos use native and web dimensions without cropping", () => {
  const portrait = loadedImageRatio({ source: { width: 600, height: 900 } });
  const wide = loadedImageRatio({
    nativeEvent: { target: { naturalWidth: 1440, naturalHeight: 480 } },
  });
  assert.equal(360 / portrait, 540);
  assert.equal(360 / wide, 120);
  assert.equal(loadedImageRatio({ source: { width: 600, height: 0 } }), null);
  assert.equal(loadedImageRatio({}), null);
});
