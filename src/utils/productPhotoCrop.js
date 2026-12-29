export const initialPhotoCrop = { x: 0.5, y: 0.5, zoom: 1 };

export function getProductPhotoCrop({ width, height }, { x, y, zoom }) {
  const size = Math.min(width, height) / zoom;
  const originX = Math.max(0, Math.min(width - size, x * width - size / 2));
  const originY = Math.max(0, Math.min(height - size, y * height - size / 2));

  return { originX, originY, width: size, height: size };
}

export function toPixelCrop(crop) {
  const size = Math.max(1, Math.floor(crop.width));
  return {
    originX: Math.floor(crop.originX),
    originY: Math.floor(crop.originY),
    width: size,
    height: size,
  };
}

// Keep the source point beneath the initial midpoint under the moving fingers.
export function movePhotoCrop(asset, start, from, to, frame) {
  const rect = getProductPhotoCrop(asset, start);
  const ratio = from.distance && to.distance ? to.distance / from.distance : 1;
  const zoom = Math.max(1, Math.min(4, start.zoom * ratio));
  const size = Math.min(asset.width, asset.height) / zoom;
  const center = (axis, origin, length) => {
    const point = origin + from[axis] * rect.width / frame;
    const offset = point - to[axis] * size / frame;
    return (Math.min(length - size, Math.max(0, offset)) + size / 2) / length;
  };
  return { zoom, x: center("x", rect.originX, asset.width), y: center("y", rect.originY, asset.height) };
}
