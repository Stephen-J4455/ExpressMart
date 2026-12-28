const MAX_IMAGE_DIMENSION = 1600;
const IMAGE_QUALITY = 0.82;

const loadImage = (uri) =>
  new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not decode selected image"));
    image.src = uri;
  });

const canvasToBlob = (canvas) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Could not compress selected image")),
      "image/jpeg",
      IMAGE_QUALITY,
    );
  });

export const compressProductImage = async (
  uri,
  pickedFile = null,
  { crop } = {},
) => {
  if (!uri) throw new Error("A local image URI is required");

  const sourceUrl = pickedFile ? URL.createObjectURL(pickedFile) : uri;
  try {
    const image = await loadImage(sourceUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const cropWidth = crop?.width ?? width;
    const cropHeight = crop?.height ?? height;
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(cropWidth, cropHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cropWidth * scale));
    canvas.height = Math.max(1, Math.round(cropHeight * scale));
    canvas.getContext("2d").drawImage(
      image,
      crop?.originX ?? 0,
      crop?.originY ?? 0,
      cropWidth,
      cropHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    const compressedFile = await canvasToBlob(canvas);
    return {
      uri: crop
        ? await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(compressedFile);
          })
        : uri,
      originalSize: pickedFile?.size || 0,
      width: canvas.width,
      height: canvas.height,
      compressedSize: compressedFile.size || 0,
      pickedFile: compressedFile,
      contentType: "image/jpeg",
      fileName: `product-${Date.now()}.jpg`,
    };
  } catch (error) {
    if (crop) throw error;
    console.warn(
      "Product image compression failed; uploading original:",
      error,
    );
    return {
      uri,
      originalSize: pickedFile?.size || 0,
      compressedSize: pickedFile?.size || 0,
      pickedFile,
      contentType: pickedFile?.type || null,
      fileName: null,
    };
  } finally {
    if (pickedFile) URL.revokeObjectURL(sourceUrl);
  }
};

export const compressProductVideo = async (uri, pickedFile = null) => {
  if (!uri) throw new Error("A local video URI is required");

  try {
    const originalSize = Number(pickedFile?.size || 0);
    const sourceFile =
      pickedFile instanceof Blob
        ? pickedFile
        : await fetch(uri)
            .then((response) => response.blob())
            .catch(() => null);

    const effectiveSize = Number(sourceFile?.size || originalSize || 0);

    if (effectiveSize <= 0 || !sourceFile) {
      return {
        uri,
        originalSize: effectiveSize,
        compressedSize: effectiveSize,
        pickedFile: sourceFile || pickedFile || null,
        contentType: sourceFile?.type || pickedFile?.type || "video/mp4",
        fileName:
          pickedFile?.name ||
          String(uri).split("?")[0].split("/").pop() ||
          "product-video.mp4",
        unchanged: true,
      };
    }

    return {
      uri,
      originalSize: effectiveSize,
      compressedSize: effectiveSize,
      pickedFile: sourceFile || pickedFile || null,
      contentType: sourceFile?.type || pickedFile?.type || "video/mp4",
      fileName:
        pickedFile?.name ||
        String(uri).split("?")[0].split("/").pop() ||
        "product-video.mp4",
      unchanged: true,
    };
  } catch (error) {
    console.warn(
      "Product video compression failed; uploading original:",
      error,
    );
    return {
      uri,
      originalSize: pickedFile?.size || 0,
      compressedSize: pickedFile?.size || 0,
      pickedFile,
      contentType: pickedFile?.type || "video/mp4",
      fileName: null,
      unchanged: true,
    };
  }
};
