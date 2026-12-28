import { useState, useRef, useEffect, useMemo } from "react";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../context/ThemeContext";
import {
  Linking,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Modal,
  StyleSheet,
  Keyboard,
  PanResponder,
  FlatList,
  useWindowDimensions,
} from "react-native";
import * as Location from "expo-location";
import { supabase } from "../lib/supabase";
import {
  Btn,
  Field,
  T,
  Row,
  Panel,
  useTask,
  Page,
} from "../services/marketplace/ui";
import { result, useResource } from "../services/marketplace/api";
import Canvas from "./Canvas";
import { openDirections } from "./openDirections";
const accra = { latitude: 5.6037, longitude: -0.187 };
export const valid = (p) =>
  Number.isFinite(p?.latitude) &&
  Math.abs(p.latitude) <= 90 &&
  Number.isFinite(p.longitude) &&
  Math.abs(p.longitude) <= 180;
export const coords = (p) => ({ latitude: p.latitude, longitude: p.longitude });
export async function locate() {
  if (!(await Location.requestForegroundPermissionsAsync()).granted)
    throw Error("Location access denied. Search or tap the map instead.");
  return coords(
    (
      await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      })
    ).coords,
  );
}
export async function lookup(body) {
  const { data, error } = await supabase.functions.invoke("maps", { body });
  if (error || data.error) throw Error(error?.message || data.error);
  return data;
}
export function Directions({ pin }) {
  if (!valid(pin)) return null;
  return (
    <Btn
      secondary
      icon="navigate-outline"
      onPress={() => openDirections(pin)}
    >
      Directions
    </Btn>
  );
}
export function MapCredit() {
  return (
    <T
      muted
      onPress={() => Linking.openURL("https://www.geoapify.com/")}
      accessibilityRole="link"
    >
      Powered by Geoapify · © OpenStreetMap contributors
    </T>
  );
}
const shadow = { boxShadow: "0 3px 16px #102b4430", elevation: 5 };
const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: "#e9efec" },
  header: { position: "absolute", gap: 10, zIndex: 2, maxWidth: 560 },
  search: {
    ...shadow,
    backgroundColor: "#fff",
    borderRadius: 30,
    flexDirection: "row",
    paddingHorizontal: 5,
    alignItems: "center",
    minHeight: 54,
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: "#102033",
    fontSize: 16,
    paddingVertical: 11,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    borderRadius: 24,
    backgroundColor: "#fff",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    minHeight: 40,
    gap: 6,
    borderWidth: 1,
    borderColor: "#dce4e9",
  },
  chipText: { fontSize: 14, fontWeight: "600", color: "#192c40" },
  dropdown: {
    ...shadow,
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  action: {
    alignSelf: "center",
    ...shadow,
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 24,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  sheet: {
    ...shadow,
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    gap: 10,
  },
  handle: {
    alignSelf: "center",
    backgroundColor: "#adbac7",
    height: 4,
    width: 42,
    borderRadius: 3,
    marginVertical: 10,
  },
  locate: {
    ...shadow,
    backgroundColor: "#fff",
    position: "absolute",
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
});
function IconButton({ name, label, onPress, style }) {
  const { colors: c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.icon, style]}
    >
      <Ionicons name={name} size={22} color={c.dark} />
    </Pressable>
  );
}
function Chip({ label, active, icon, onPress }) {
  const { colors: c } = useTheme();
  const color = active ? c.light : c.dark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[
        styles.chip,
        { backgroundColor: active ? c.dark : c.surface, borderColor: c.border },
      ]}
    >
      {!!icon && <Ionicons name={icon} size={16} color={color} />}
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </Pressable>
  );
}

// Overlay search, location and the bottom panel on a single edge-to-edge canvas.
function MapScreen({
  onBack,
  onLocation,
  placeholder,
  searchText = "",
  onText,
  filters,
  children,
  expanded,
  ...map
}) {
  const safe = useSafeAreaInsets(),
    { height, width } = useWindowDimensions();
  const { colors: c } = useTheme();
  const [term, change] = useState(""),
    [hits, results] = useState([]),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [sheetHeight, measure] = useState(118);
  const sequence = useRef(0);
  const value = onText ? searchText : term;
  const reset = () => {
    sequence.current++;
    results([]);
    warn("");
    wait(false);
  };
  const update = (text) => {
    reset();
    (onText || change)(text);
  };
  const pick = (p) => {
    update("");
    Keyboard.dismiss();
    onLocation(coords(p));
  };
  const request = async (gps) => {
    reset();
    Keyboard.dismiss();
    const id = sequence.current;
    if (!gps && value.trim().length < 3)
      return warn("Enter at least three characters for an address.");
    wait(true);
    try {
      if (gps) {
        const p = await locate();
        if (id === sequence.current) pick(p);
      } else {
        const { places } = await lookup({ search: value.trim() });
        if (id !== sequence.current) return;
        results(places);
        if (!places.length) warn("No addresses found. Try a landmark.");
      }
    } catch (e) {
      if (id === sequence.current) warn(e.message);
    } finally {
      if (id === sequence.current) wait(false);
    }
  };
  const wide = width >= 820,
    side = wide
      ? {
          left: safe.left + 16,
          width: 400,
          right: undefined,
          bottom: 16,
          borderRadius: 24,
        }
      : {};
  const bottom = wide ? safe.bottom + 8 : sheetHeight + 6;
  return (
    <View style={styles.surface}>
      <Canvas {...map} bottom={bottom} />
      {(!expanded || wide) && (
        <IconButton
          name="locate"
          label="Use my location"
          onPress={() => request(true)}
          style={[
            styles.locate,
            { backgroundColor: c.surface },
            { bottom: bottom + 30, right: safe.right + 14 },
          ]}
        />
      )}
      <View
        pointerEvents="box-none"
        style={[
          styles.header,
          { top: safe.top + 12, left: safe.left + 12, right: safe.right + 12 },
          wide && { width: 408 },
        ]}
      >
        <View style={[styles.search, { backgroundColor: c.surface }]}>
          <IconButton name="arrow-back" label="Back" onPress={onBack} />
          <TextInput
            accessibilityLabel={placeholder}
            placeholder={placeholder}
            placeholderTextColor={c.muted}
            style={[styles.input, { color: c.dark }]}
            value={value}
            onChangeText={update}
            onSubmitEditing={() => request(false)}
            returnKeyType="search"
          />
          {!!value && (
            <IconButton
              name="close"
              label="Clear search"
              onPress={() => update("")}
            />
          )}
          {busy ? (
            <ActivityIndicator style={styles.icon} color="#bc2450" />
          ) : (
            <IconButton
              name="search"
              label="Search addresses"
              onPress={() => request(false)}
            />
          )}
        </View>
        {error || hits.length > 0 ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={[
              styles.dropdown,
              { backgroundColor: c.surface, maxHeight: height * 0.38 },
            ]}
            contentContainerStyle={{ paddingVertical: 10 }}
          >
            {!!error && (
              <Pressable onPress={reset} style={styles.row}>
                <Text style={{ flex: 1, color: c.primary }}>{error}</Text>
                <Ionicons name="close" size={20} />
              </Pressable>
            )}
            {hits.map((p, i) => (
              <Pressable
                accessibilityRole="button"
                key={i}
                style={[styles.row, { paddingVertical: 13 }]}
                onPress={() => pick(p)}
              >
                <Ionicons name="location-outline" size={21} color="#bd2450" />
                <Text style={{ color: c.dark, flex: 1, fontSize: 15 }}>
                  {p.label}
                </Text>
              </Pressable>
            ))}
            {!!hits.length && (
              <Text
                style={{ color: c.muted }}
                onPress={() => Linking.openURL("https://www.geoapify.com/")}
              >
                Powered by Geoapify · © OpenStreetMap contributors
              </Text>
            )}
          </ScrollView>
        ) : (
          filters
        )}
      </View>
      <View
        onLayout={(e) => measure(e.nativeEvent.layout.height)}
        style={[
          styles.sheet,
          {
            backgroundColor: c.background,
            paddingBottom: Math.max(safe.bottom, 14),
            paddingLeft: Math.max(safe.left, 18),
            paddingRight: Math.max(safe.right, 18),
          },
          side,
        ]}
      >
        {children}
      </View>
    </View>
  );
}
function PickScreen({ value, close, confirm }) {
  const [pin, mark] = useState(valid(value) ? coords(value) : null),
    [recenter, focus] = useState(0);
  return (
    <MapScreen
      onBack={close}
      onLocation={(p) => {
        mark(p);
        focus((n) => n + 1);
      }}
      recenter={recenter}
      placeholder="Search for an address"
      center={pin || accra}
      pin={pin}
      onPick={mark}
    >
      <View style={{ paddingTop: 18, gap: 4 }}>
        <T big>{pin ? "Confirm location" : "Choose a location"}</T>
        <T muted>
          {pin
            ? pin.latitude.toFixed(5) +
              ", " +
              pin.longitude.toFixed(5) +
              " · Drag the pin to adjust"
            : "Tap the map, search or use your GPS."}
        </T>
      </View>
      <Btn disabled={!pin} icon="checkmark" onPress={() => confirm(pin)}>
        Confirm pin
      </Btn>
    </MapScreen>
  );
}
export function Picker({ value, set, label = "Choose a pin" }) {
  const [open, toggle] = useState(false);
  const { working, run } = useTask();
  const close = () => toggle(false);
  return (
    <Panel>
      <Row>
        <Btn onPress={() => toggle(true)} icon="map-outline">
          {valid(value) ? "Edit pin on map" : label}
        </Btn>
        <Btn
          secondary
          disabled={working}
          icon="locate-outline"
          onPress={() => run(async () => set(await locate()))}
        >
          Use my location
        </Btn>
      </Row>
      {valid(value) && (
        <Row>
          <T>
            {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
          </T>
          <Btn secondary onPress={() => set(null)}>
            Clear pin
          </Btn>
        </Row>
      )}
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={close}
      >
        {open && (
          <PickScreen
            value={value}
            close={close}
            confirm={(p) => {
              set(p);
              close();
            }}
          />
        )}
      </Modal>
    </Panel>
  );
}
export const addressExtras = (a) => ({
  latitude: a.latitude ?? null,
  longitude: a.longitude ?? null,
  ghana_post_gps: a.ghana_post_gps || "",
  delivery_notes: a.delivery_notes || "",
});
export function AddressFields({ value, set }) {
  const merge = (x) => set((old) => ({ ...old, ...x }));
  return (
    <>
      <Picker
        label="Pin delivery location"
        value={value}
        set={(p) => merge(p || { latitude: null, longitude: null })}
      />
      <Field
        label="GhanaPost GPS · optional"
        value={value.ghana_post_gps}
        set={(v) => merge({ ghana_post_gps: v })}
      />
      <Field
        label="Landmark or delivery instructions"
        value={value.delivery_notes}
        set={(v) => merge({ delivery_notes: v })}
      />
    </>
  );
}
async function nearbyPlaces(origin, km) {
  const places = await result(
    supabase.rpc("nearby_places", {
      lat: origin.latitude,
      lng: origin.longitude,
      km,
    }),
  );
  // The nearby RPC only returns locations. Fetch images in batches per kind.
  const images = new Map();
  await Promise.all(
    ["store", "service"].map(async (kind) => {
      const ids = places.filter((p) => p.kind === kind).map((p) => p.place_id);
      if (!ids.length) return;
      const store = kind === "store";
      const { data } = await supabase
        .from(store ? "express_sellers" : "express_services")
        .select(store ? "id,avatar" : "id,media")
        .in("id", ids);
      for (const row of data || []) {
        const url = store ? row.avatar : row.media?.[0];
        if (typeof url === "string" && /^https?:\/\//i.test(url))
          images.set(kind + row.id, url);
      }
    }),
  );
  return places.map((p) => ({ ...p, image: images.get(p.kind + p.place_id) }));
}

function PlaceIcon({ place }) {
  const [failed, setFailed] = useState(null);
  const store = place.kind === "store";
  if (place.image && failed !== place.image)
    return (
      <Image
        source={{ uri: place.image }}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "white" }}
        contentFit={store ? "contain" : "cover"}
        onError={() => setFailed(place.image)}
      />
    );
  return (
    <View style={[styles.icon, { backgroundColor: store ? "#daf6ef" : "#eee7ff" }]}>
      <Ionicons
        name={store ? "storefront" : "briefcase"}
        color={store ? "#007562" : "#7140bc"}
        size={20}
      />
    </View>
  );
}

export function Nearby({ navigation: nav }) {
  const [origin, move] = useState(accra),
    center = useRef(accra),
    [km, radius] = useState(5),
    [kind, filter] = useState("All"),
    [q, search] = useState(""),
    [selected, select] = useState(null),
    [today, available] = useState(false),
    [stars, rate] = useState(false);
  const state = useResource(() => nearbyPlaces(origin, km), [origin, km]);
  const rows = (state.data || []).filter(
    (p) =>
      (kind === "All" || kind === p.kind) &&
      (!today || p.available_today) &&
      (!stars || p.stars >= 4) &&
      [p.title, p.category]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const { height, width } = useWindowDimensions();
  const [expanded, expand] = useState(false),
    [moved, pan] = useState(false),
    [ranges, showRanges] = useState(false),
    [focus, recenter] = useState(0);
  const { colors: c } = useTheme();
  const drag = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6,
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dy) > 10) expand(g.dy < 0);
        },
      }),
    [],
  );
  const pick = (p, resetZoom = true) => {
    center.current = p;
    move(p);
    pan(false);
    select(null);
    expand(false);
    showRanges(false);
    if (resetZoom) recenter((n) => n + 1);
  };
  const active = rows.includes(selected) ? selected : null;
  const preview = (p) => (
    <View style={{ gap: 9, paddingVertical: 8 }}>
      <View style={styles.row}>
        <PlaceIcon place={p} />
        <View style={{ flex: 1 }}>
          <T bold numberOfLines={1}>
            {p.title}
          </T>
          <T muted numberOfLines={1}>
            {p.category || p.kind} · {p.distance_km.toFixed(1)} km
            {p.stars > 0 ? " · ★ " + Number(p.stars).toFixed(1) : ""}
          </T>
        </View>
        {active === p && !expanded && (
          <IconButton
            name="close"
            label="Dismiss preview"
            style={{ backgroundColor: c.surface }}
            onPress={() => select(null)}
          />
        )}
      </View>
      <Row>
        <Btn
          onPress={() =>
            p.kind === "store"
              ? nav.navigate("Store", { sellerId: p.store_id })
              : nav.navigate("ServiceDetail", { id: p.place_id })
          }
        >
          View {p.kind}
        </Btn>
        <Directions pin={p} />
      </Row>
    </View>
  );
  const chips = (
    <View pointerEvents="box-none" style={{ gap: 10 }}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 7 }}
      >
        <Chip
          icon="options-outline"
          active={ranges}
          label={km + " km"}
          onPress={() => showRanges(!ranges)}
        />
        {["store", "service"].map((k) => (
          <Chip
            key={k}
            icon={k === "store" ? "storefront-outline" : "briefcase-outline"}
            label={k === "store" ? "Stores" : "Services"}
            active={kind === k}
            onPress={() => {
              filter(kind === k ? "All" : k);
              select(null);
            }}
          />
        ))}
        <Chip
          icon="star"
          label="4+"
          active={stars}
          onPress={() => rate(!stars)}
        />
        <Chip
          label="Available today"
          active={today}
          onPress={() => {
            available(!today);
            if (!today) filter("service");
          }}
        />
      </ScrollView>
      {ranges ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}
        >
          {[1, 5, 10, 25, 50].map((n) => (
            <Chip
              key={n}
              label={n + " km"}
              active={km === n}
              onPress={() => {
                radius(n);
                pick(center.current);
              }}
            />
          ))}
        </ScrollView>
      ) : (
        moved &&
        !expanded && (
          <Pressable
            accessibilityRole="button"
            style={[styles.action, { backgroundColor: c.surface }]}
            onPress={() => pick(center.current, false)}
          >
            <Ionicons name="refresh" size={18} color={c.primaryDark} />
            <Text style={[styles.chipText, { color: c.dark }]}>
              Search this area
            </Text>
          </Pressable>
        )
      )}
    </View>
  );
  return (
    <MapScreen
      center={origin}
      pin={origin}
      km={km}
      places={rows}
      selected={active}
      recenter={focus}
      expanded={expanded}
      onLocation={pick}
      onPick={(p) => pick(p, false)}
      select={(p) => {
        select(p);
        expand(false);
        showRanges(false);
      }}
      onMove={(p) => {
        center.current = p;
        pan(
          Math.abs(p.latitude - origin.latitude) +
            Math.abs(p.longitude - origin.longitude) >
            0.0001,
        );
      }}
      onBack={() => (nav.canGoBack() ? nav.goBack() : nav.navigate("Main"))}
      placeholder="Search nearby or find an address"
      searchText={q}
      onText={(v) => {
        search(v);
        select(null);
      }}
      filters={chips}
    >
      <View {...drag.panHandlers}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => expand(!expanded)}
        >
          <View style={styles.handle} />
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <T big>
                {state.busy
                  ? "Searching…"
                  : state.error
                    ? "Search unavailable"
                    : rows.length + " nearby"}
              </T>
              <T muted numberOfLines={1}>
                {state.error ||
                  (!rows.length && !state.busy
                    ? "Try a larger radius or another area"
                    : "Within " + km + " km · Straight-line distance")}
              </T>
            </View>
            {state.busy ? (
              <ActivityIndicator color={c.primary} />
            ) : (
              <Ionicons
                name={expanded ? "chevron-down" : "list"}
                size={24}
                color={c.dark}
              />
            )}
          </View>
        </Pressable>
      </View>
      {state.error && (
        <Btn secondary onPress={state.reload}>
          Retry search
        </Btn>
      )}
      {expanded ? (
        <FlatList
          style={{
            maxHeight: Math.max(80, height - (width >= 820 ? 320 : 290)),
          }}
          keyboardShouldPersistTaps="handled"
          data={rows}
          keyExtractor={(p) => p.kind + p.place_id}
          renderItem={({ item }) => preview(item)}
          ItemSeparatorComponent={() => (
            <View style={{ height: 1, backgroundColor: c.border }} />
          )}
          ListFooterComponent={
            <Btn secondary onPress={() => nav.navigate("Rider")}>
              Join a delivery as rider
            </Btn>
          }
        />
      ) : active ? (
        preview(active)
      ) : (
        <Row>
          <Btn secondary icon="list-outline" onPress={() => expand(true)}>
            View list
          </Btn>
          <Btn
            secondary
            icon="bicycle-outline"
            onPress={() => nav.navigate("Rider")}
          >
            Rider
          </Btn>
        </Row>
      )}
    </MapScreen>
  );
}
export function StoreDirections({ sellerId }) {
  const { data } = useResource(
    () =>
      sellerId
        ? result(
            supabase
              .from("express_store_maps")
              .select("latitude,longitude")
              .eq("seller_id", sellerId)
              .eq("published", true)
              .eq("blocked", false)
              .maybeSingle(),
          )
        : null,
    [sellerId],
  );
  return <Directions pin={data} />;
}
export function BusinessMap({ route }) {
  const seller_id = route.params.sellerId;
  const state = useResource(
    () =>
      result(
        supabase
          .from("express_store_maps")
          .select("*")
          .eq("seller_id", seller_id)
          .maybeSingle(),
      ),
    [seller_id],
  );
  const [draft, set] = useState(null),
    { run, working } = useTask();
  const form = draft || state.data || { published: false, pickup: false };
  const update = (x) => set({ ...form, ...x });
  const fields = {
    radius_km: "Maximum road distance in km · 0 for unlimited",
    base_fee: "Base delivery fee (GH₵)",
    delivery_per_km: "Delivery per km (GH₵)",
    free_over: "Free delivery from (GH₵) · 0 disables",
    visit_per_km: "Home visit per km (GH₵)",
  };
  return (
    <Page title="Business location" state={state} working={working}>
      <T>
        Publish only a business location. Published pins and rates are public.
        Unpublishing disables map pricing and pickup.
      </T>
      <Picker
        value={form}
        set={(p) => update(p || { latitude: null, longitude: null })}
      />
      <Field
        label="Location label"
        value={form.label}
        set={(label) => update({ label })}
      />
      <T muted>
        Setting a delivery amount, threshold or radius replaces product shipping
        with base plus road distance. Radius applies to home visits too.
      </T>
      {Object.entries(fields).map(([k, label]) => (
        <Field
          key={k}
          number
          label={label}
          value={form[k] ?? "0"}
          set={(x) => update({ [k]: x })}
        />
      ))}
      {["pickup", "published"].map((k) => (
        <Btn
          key={k}
          secondary={!form[k]}
          onPress={() => update({ [k]: !form[k] })}
        >
          {k === "pickup" ? "Allow pickup" : "Publish pin"} ·{" "}
          {form[k] ? "Yes" : "No"}
        </Btn>
      ))}
      {form.blocked && <T>Hidden by an administrator</T>}
      <Btn
        disabled={working || state.busy}
        onPress={() =>
          run(async () => {
            if (!valid(form)) throw Error("Choose your business location");
            const row = {
              seller_id,
              ...coords(form),
              published: form.published,
              pickup: form.pickup,
              label: form.label || "",
            };
            for (const k in fields) {
              row[k] = Number(form[k] || 0);
              if (!Number.isFinite(row[k]) || row[k] < 0)
                throw Error("Check your rates");
            }
            const pins = supabase.from("express_store_maps");
            if (state.data) {
              const { seller_id: id, ...changes } = row;
              await result(
                pins
                  .update(changes)
                  .eq("seller_id", id)
                  .select("seller_id")
                  .single(),
              );
            } else await result(pins.insert(row));
            set(null);
            state.reload();
          }, "Business location saved")
        }
      >
        Save location and rates
      </Btn>
    </Page>
  );
}
export function useRoutes(body, key) {
  const [state, set] = useState({}),
    [version, retry] = useState(0);
  const token = JSON.stringify([body, key, version]);
  useEffect(() => {
    if (!body) return;
    let active = true,
      timer;
    const delay = setTimeout(
      () =>
        lookup(body)
          .then((data) => {
            if (active) {
              set({ token, data });
              if (data.id)
                timer = setTimeout(
                  () =>
                    set({
                      token,
                      error: "Refresh your estimate before checkout",
                    }),
                  14 * 60000,
                );
            }
          })
          .catch((e) => {
            if (active) set({ token, error: e.message });
          }),
      350,
    );
    return () => {
      active = false;
      clearTimeout(delay);
      clearTimeout(timer);
    };
  }, [token]);
  return {
    ...(state.token === token ? state : {}),
    retry: () => retry((v) => v + 1),
  };
}
export function Estimate({ quote }) {
  if (quote.error)
    return (
      <Panel>
        <T>{quote.error}</T>
        <Btn secondary onPress={quote.retry}>
          Refresh estimate
        </Btn>
      </Panel>
    );
  if (!quote.data) return <T muted>Checking delivery options…</T>;
  return Object.entries(quote.data.routes).map(([id, r]) => (
    <Panel key={id}>
      <T bold>
        {r.name} · GH₵{r.fee.toFixed(2)}
      </T>
      <T>
        {r.pickup
          ? "Collect in store"
          : (r.meters / 1000).toFixed(1) +
            " km · " +
            r.minutes +
            " min driving"}
      </T>
      {!r.pickup && <MapCredit />}
      {r.pickup && (
        <Directions pin={{ latitude: r.origin[0], longitude: r.origin[1] }} />
      )}
    </Panel>
  ));
}
