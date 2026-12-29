import { useState } from "react";
import {
  View,
  Pressable,
  TextInput,
  ScrollView,
  FlatList,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Listing, categoryStyle } from "./Listing";
import { useTheme } from "../../context/ThemeContext";
import { locate } from "../../maps/Location";
import { T, Btn, Row, Choices, Field, useTask } from "./ui";
import { coordinates } from "./model";

export default function Directory({
  nav,
  user,
  state,
  matches,
  categories,
  search,
  loadMore,
}) {
  const { colors: c, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const columns = width >= 1010 ? 3 : width >= 690 ? 2 : 1;
  const {
    query,
    setQuery,
    category,
    setCategory,
    mode,
    setMode,
    area,
    setArea,
    gps,
    setGps,
  } = search;
  const [filters, showFilters] = useState(false);
  const { working, run } = useTask();
  const nearby = coordinates(gps);
  const filtered = mode !== "Any" || !!area || !!gps;
  const reset = () => {
    setQuery("");
    setCategory("All");
    setMode("Any");
    setArea("");
    setGps("");
    showFilters(false);
  };
  const accent = isDark ? "#ff8eac" : "#b51c53";
  const tint = isDark ? "#381d30" : "#fff0f4";
  const shortcuts = [
    ["calendar-outline", "My bookings", user ? "Bookings" : "Auth"],
    ["map-outline", "Nearby map", "Nearby"],
    ["add-circle-outline", "Offer a service", user ? "ServiceStudio" : "Auth", true],
    ...(user ? [["briefcase-outline", "My services", "ServiceStudio", false]] : []),
  ];
  const selected = categories.find((x) => x.name === category);
  return (
    <FlatList
      key={columns}
      numColumns={columns}
      columnWrapperStyle={
        columns > 1 ? { justifyContent: "space-between" } : undefined
      }
      contentContainerStyle={s.list}
      keyboardShouldPersistTaps="handled"
      data={matches}
      keyExtractor={(x) => x.id}
      initialNumToRender={6}
      windowSize={5}
      refreshing={state.busy}
      onRefresh={state.reload}
      ListHeaderComponent={
        <View style={s.header}>
          <View style={s.line}>
            <View
              style={[
                s.search,
                { backgroundColor: c.surfaceAlpha, borderColor: c.border },
              ]}
            >
              <Ionicons name="search" size={21} color={c.muted} />
              <TextInput
                accessibilityLabel="Search services or providers"
                placeholder="Search services or providers"
                placeholderTextColor={c.muted}
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                style={{ flex: 1, color: c.dark, fontSize: 15, minWidth: 0 }}
              />
              {!!query && (
                <Pressable
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                  onPress={() => setQuery("")}
                >
                  <Ionicons name="close-circle" size={20} color={c.muted} />
                </Pressable>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Service filters"
              accessibilityState={{ expanded: filters }}
              onPress={() => showFilters(!filters)}
              style={[
                s.filter,
                { backgroundColor: filtered || filters ? accent : c.dark },
              ]}
            >
              <Ionicons name="options-outline" size={24} color={c.background} />
            </Pressable>
          </View>
          {filters && (
            <View style={[s.panel, { borderColor: c.border }]}>
              <T bold>How do you want the service?</T>
              <Choices
                values={["Any", "Online", "Home visit", "On site"]}
                value={mode}
                set={setMode}
              />
              <Field
                placeholder="Town or neighbourhood"
                value={area}
                set={setArea}
              />
              <Row>
                <Btn
                  secondary
                  icon="locate-outline"
                  disabled={working}
                  onPress={() =>
                    run(async () => {
                      const p = await locate();
                      setGps(p.latitude + ", " + p.longitude);
                    })
                  }
                >
                  {working ? "Locating…" : "Nearest first"}
                </Btn>
                {!!gps && (
                  <Btn secondary onPress={() => setGps("")}>
                    Clear location
                  </Btn>
                )}
              </Row>
              <Field
                placeholder="Or enter latitude, longitude"
                value={gps}
                set={setGps}
              />
              {!!gps && !nearby && (
                <T style={{ color: accent }}>
                  Enter two valid coordinates separated by a comma.
                </T>
              )}
              <Row>
                <Btn secondary onPress={reset}>
                  Reset all
                </Btn>
                <Btn
                  disabled={(!!gps && !nearby) || working}
                  onPress={() => showFilters(false)}
                >
                  Show results ({matches.length})
                </Btn>
              </Row>
            </View>
          )}
          <View style={{ flexDirection: "row", gap: 6 }}>
            {shortcuts.map(([icon, text, target, create]) => (
              <Pressable
                key={text}
                accessibilityRole="button"
                onPress={() =>
                  target === "ServiceStudio"
                    ? nav.navigate(target, { create })
                    : nav.navigate(target)
                }
                style={[s.shortcut, { backgroundColor: tint }]}
              >
                <Ionicons name={icon} size={19} color={accent} />
                <T
                  bold
                  style={{ fontSize: 12, color: accent, textAlign: "center" }}
                >
                  {text}
                </T>
              </Pressable>
            ))}
          </View>
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {["All", ...categories.map((x) => x.name)].map((name) => {
              const [label, icon, bg, ink] = categoryStyle(name),
                active = name === category;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={name}
                  accessibilityState={{ selected: active }}
                  onPress={() => setCategory(name)}
                  style={s.category}
                >
                  <View
                    style={[
                      s.circle,
                      { backgroundColor: active ? c.dark : bg },
                    ]}
                  >
                    <Ionicons
                      name={icon}
                      color={active ? c.background : ink}
                      size={24}
                    />
                  </View>
                  <T
                    bold={active}
                    muted={!active}
                    style={{ fontSize: 12 }}
                    numberOfLines={1}
                  >
                    {label}
                  </T>
                  <View
                    style={{
                      height: 3,
                      width: 22,
                      borderRadius: 3,
                      backgroundColor: active ? c.primary : "transparent",
                    }}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
          {!!selected?.examples && <T muted>{selected.examples}</T>}
          {filtered && !filters && (
            <Pressable onPress={() => showFilters(true)} style={s.line}>
              <Ionicons name="options-outline" size={18} color={accent} />
              <T style={{ flex: 1, color: accent }}>
                {[
                  mode !== "Any" && mode,
                  area,
                  nearby ? "Nearest first" : gps ? "Check coordinates" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </T>
            </Pressable>
          )}
          <View style={s.line}>
            <T big style={{ flex: 1 }}>
              {nearby
                ? "Closest providers"
                : query.trim()
                  ? "Search results"
                  : category === "All"
                    ? "Recommended for you"
                    : category}
            </T>
            {!state.busy && <T muted>{matches.length}</T>}
            {(filtered || category !== "All" || !!query) && (
              <Pressable accessibilityRole="button" onPress={reset} hitSlop={6}>
                <T bold style={{ color: accent }}>
                  Reset
                </T>
              </Pressable>
            )}
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <Listing
          item={item}
          nav={nav}
          width={columns === 3 ? "32%" : columns === 2 ? "49%" : "100%"}
        />
      )}
      ListEmptyComponent={
        !state.busy ? (
          <View style={s.empty}>
            <Ionicons name="search-outline" size={36} color={c.muted} />
            <T bold>No services found</T>
            <T muted>Try another service, area or category.</T>
            {(filtered || category !== "All" || !!query) && (
              <Btn secondary onPress={reset}>
                Clear filters
              </Btn>
            )}
          </View>
        ) : null
      }
      ListFooterComponent={
        loadMore ? (
          <Btn disabled={state.busy} onPress={loadMore}>
            Show more providers
          </Btn>
        ) : null
      }
    />
  );
}
const s = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingBottom: 50, gap: 16 },
  header: { gap: 16 },
  line: { flexDirection: "row", alignItems: "center", gap: 7 },
  search: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderRadius: 17,
    minHeight: 50,
  },
  filter: {
    height: 50,
    width: 50,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  panel: { borderRadius: 18, borderWidth: 1, padding: 13, gap: 12 },
  shortcut: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    padding: 8,
    borderRadius: 14,
  },
  category: { width: 66, alignItems: "center", gap: 5 },
  circle: {
    width: 50,
    height: 50,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { alignItems: "center", gap: 10, paddingVertical: 38 },
});
