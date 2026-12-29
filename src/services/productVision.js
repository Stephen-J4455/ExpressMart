import { Platform } from "react-native";
import { fetch } from "expo/fetch";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";
import { supabase, supabaseAnonKey, supabaseUrl } from "../lib/supabase";
import { productEvents } from "../../supabase/functions/_shared/productStream";

export async function visionImage(source) {
  if (Math.max(source.width, source.height) > 800) {
    let context, image, result;
    try {
      context = ImageManipulator.manipulate(source.uri);
      context.resize(
        source.width >= source.height ? { width: 800 } : { height: 800 },
      );
      image = await context.renderAsync();
      result = await image.saveAsync({
        format: SaveFormat.JPEG,
        compress: 0.76,
        base64: true,
      });
      if (
        result.base64 && (!source.compressedSize ||
          result.base64.length * 0.75 < source.compressedSize)
      ) {
        return `data:image/jpeg;base64,${result.base64}`;
      }
    } catch {
      // Use the already compressed listing photo if resizing is unavailable.
    } finally {
      image?.release();
      context?.release();
      if (result?.uri && result.uri !== source.uri) {
        if (Platform.OS === "web") URL.revokeObjectURL(result.uri);
        else {
          FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
        }
      }
    }
  }
  if (Platform.OS === "web") {
    if (source.uri.startsWith("data:image/jpeg;base64,")) return source.uri;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(source.pickedFile);
    });
  }
  const data = await FileSystem.readAsStringAsync(source.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return `data:image/jpeg;base64,${data}`;
}

export async function requestVision(body, signal, preview) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return { success: false, error: "Please sign in again." };
  }
  const response = await fetch(`${supabaseUrl}/functions/v1/product-vision`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      apikey: supabaseAnonKey,
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  });
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    return response.json();
  }
  for await (const event of productEvents(response)) {
    if (signal.aborted) throw new Error("Cancelled");
    if (event.preview) preview(event.preview);
    if (event.result) return event.result;
  }
  throw new Error("Incomplete product response");
}
