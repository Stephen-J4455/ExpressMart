// Keep the existing string URL schema. R2 preserves the suffix when adding
// its unique key prefix, so no network lookup is needed to size a feed card.
export const dimensionSuffix = (width, height) =>
  width > 0 && height > 0 ? "-size-" + width + "x" + height : "";

export function productAspectRatio(uri) {
  const match = uri?.match(/-size-(\d+)x(\d+)\.\w+(?:[?#]|$)/i);
  const ratio = match && Number(match[1]) / Number(match[2]);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

export const isProductPreview = (uri) =>
  typeof uri === "string" && /-preview-size-\d+x\d+\.jpg(?:[?#]|$)/i.test(uri);

// Expo Image exposes source dimensions. React Native Web wraps the DOM load event.
export function loadedImageRatio(event) {
  const source = event?.source ?? event?.nativeEvent?.source;
  const target = event?.nativeEvent?.target;
  const width = source?.width ?? target?.naturalWidth;
  const height = source?.height ?? target?.naturalHeight;
  const ratio = width / height;
  return width > 0 && height > 0 && Number.isFinite(ratio) ? ratio : null;
}
