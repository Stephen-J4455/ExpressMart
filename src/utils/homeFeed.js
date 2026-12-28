// Space videos two products behind their listings. Only the final two
// pending videos can shift when another page arrives.
export function mixProductVideos(products) {
  const rows = [];
  const pending = [];
  for (const product of products) {
    rows.push(product);
    pending.push(product.video_url || product.video_hls_url ? product : null);
    if (pending.length > 2) appendVideo(pending.shift());
  }
  pending.forEach(appendVideo);
  return rows;

  function appendVideo(product) {
    if (product)
      rows.push({
        __type: "product_video",
        id: product.id + "-video",
        product,
      });
  }
}

// Only mounted rows subscribe. Keep image permission for the lifetime of a
// mounted card so reversing direction doesn't flash a placeholder.
export function createFeedVisibility() {
  const listeners = new Map();
  let nearby = new Set();
  let candidate = null;
  let active = null;
  let allowed = false;
  let scrolling = false;
  let timer;

  function updateVideo(id) {
    const previous = active;
    active = id;
    listeners.get(previous)?.();
    listeners.get(id)?.();
  }

  function selectVideo(id) {
    clearTimeout(timer);
    candidate = id;
    if (active !== id) updateVideo(null);
    if (allowed && !scrolling && id && !active) {
      timer = setTimeout(() => updateVideo(id), 180);
    }
  }

  return {
    subscribe(id, notify) {
      listeners.set(id, notify);
      return () => listeners.delete(id);
    },
    nearby: (id) => nearby.has(id),
    playing: (id) => active === id,
    beginScroll() {
      scrolling = true;
      clearTimeout(timer);
    },
    endScroll() {
      scrolling = false;
      selectVideo(candidate);
    },
    allowPlayback(value) {
      allowed = value;
      if (!value) {
        scrolling = false;
        updateVideo(null);
      }
      selectVideo(candidate);
    },
    pairs: [
      {
        viewabilityConfig: { itemVisiblePercentThreshold: 1 },
        onViewableItemsChanged({ viewableItems }) {
          const next = new Set();
          for (const { index } of viewableItems) {
            for (let i = index - 1; i <= index + 3; i++) next.add(i);
          }
          const previous = nearby;
          nearby = next;
          for (const index of next) {
            if (!previous.has(index)) listeners.get(index)?.();
          }
        },
      },
      {
        viewabilityConfig: { itemVisiblePercentThreshold: 60 },
        onViewableItemsChanged({ viewableItems }) {
          const video = viewableItems.find(
            ({ item }) => item?.__type === "product_video",
          );
          const id = video?.item.id ?? null;
          if (id !== candidate) selectVideo(id);
        },
      },
    ],
  };
}
