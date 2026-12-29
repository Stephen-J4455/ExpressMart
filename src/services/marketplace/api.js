import { mobileCheckout } from "../MobileCheckout";
import { supabase } from "../../lib/supabase";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import {
  compressProductImage,
  compressProductVideo,
} from "../../utils/compressImage";
import { uploadToR2Presigned } from "../r2Storage";
import { Linking, Platform } from "react-native";

export async function result(promise) {
  const { data, error } = await promise;
  if (error) {
    if (["PGRST205", "PGRST202", "PGRST200", "42P01"].includes(error.code))
      throw Error(
        "Services are temporarily unavailable. Please try again later.",
      );
    throw Error(error.message);
  }
  return data;
}
export const table = (name) => supabase.from("express_service_" + name);
export const action = (op, p) =>
  result(supabase.rpc("service_action", { op, p }));
export const fields =
  "*,seller:express_sellers(id,name,avatar,is_verified,location,plan:express_service_plans(premium_until,verification)),area:express_service_areas(*),packages:express_service_packages(*),hours:express_service_availability(*),reviews:express_service_reviews(rating,comment,created_at)";
// The editor needs availability and packages, but never downloads customer reviews.
const studioFields =
  "*,seller:express_sellers(is_verified,plan:express_service_plans(premium_until,verification)),area:express_service_areas(*),packages:express_service_packages(*),hours:express_service_availability(*)";
export const bookingFields =
  "*,service:express_services(media),quotes:express_service_quotes(*),seller:express_sellers(id,name,avatar),customer:express_profiles!express_service_bookings_customer_id_fkey(full_name),review:express_service_reviews(rating)";
export async function listings({ sellerId, manage = false, limit = 100 } = {}) {
  let q = supabase
    .from("express_services")
    .select(manage ? studioFields : fields)
    .order("sponsored_until", { ascending: false, nullsFirst: false })
    .order("featured_until", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (!manage) q = q.eq("status", "active").eq("seller.is_active", true);
  if (sellerId) q = q.eq("seller_id", sellerId);
  return (await result(q)).filter((x) => manage || x.seller);
}

export function useResource(load, deps) {
  const [version, set] = useState(0);
  const [state, update] = useState({ busy: true });
  useFocusEffect(
    useCallback(() => {
      let live = true;
      update((old) => ({ ...old, busy: true, error: null }));
      Promise.resolve()
        .then(load)
        .then((data) => {
          if (live) update({ data, busy: false });
        })
        .catch((e) => {
          if (live) update({ error: e.message, busy: false });
        });
      return () => {
        live = false;
      };
    }, [...deps, version]),
  );
  return { ...state, reload: useCallback(() => set((v) => v + 1), []) };
}

export async function pickMedia({ video = false, privateUser } = {}) {
  const selected = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: [video ? "videos" : "images"],
    quality: 0.85,
  });
  if (selected.canceled) return;
  const a = selected.assets[0];
  const file = await (video ? compressProductVideo : compressProductImage)(
    a.uri,
    a.file,
  );
  if (privateUser) {
    const path = privateUser + "/" + Date.now() + ".jpg";
    const bytes =
      Platform.OS === "web"
        ? await (
            file.pickedFile || (await (await fetch(file.uri)).blob())
          ).arrayBuffer()
        : await new File(file.uri).arrayBuffer();
    await result(
      supabase.storage
        .from("service-requests")
        .upload(path, bytes, { contentType: file.contentType || "image/jpeg" }),
    );
    return path;
  }
  const { publicUrl } = await uploadToR2Presigned({
    ...file,
    folder: "services",
    contentType: file.contentType || (video ? "video/mp4" : "image/jpeg"),
  });
  return publicUrl;
}
export async function attachmentUrl(path) {
  const { signedUrl } = await result(
    supabase.storage.from("service-requests").createSignedUrl(path, 300),
  );
  if (!signedUrl) throw Error("Photo unavailable");
  return signedUrl;
}
export async function payment(body) {
  const { data, error } = await supabase.functions.invoke("service-payment", {
    body: {...body,mobileCheckout:true},
  });
  if (error || data?.error)
    throw Error(
      data?.error ||
        (await error?.context
          ?.json?.()
          .then((r) => r.error)
          .catch(() => null)) ||
        error?.message ||
        "Payment unavailable",
    );
  if (data.gateway==="telcopay") return mobileCheckout(data);
  if (data.url) await Linking.openURL(data.url);
  return data;
}
