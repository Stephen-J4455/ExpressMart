import { aiChoice } from "../../hooks/useAssistantActions";
import { useAssistantActions,aiField } from "../../hooks/useAssistantActions";
import { Picker, Directions, Estimate, useRoutes } from "../../maps/Location";
import { useState, useMemo } from "react";
import Directory from "./Directory";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  View,
  ScrollView,
  Pressable,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { ServiceOverview } from "./ServiceOverview";
import { useTheme } from "../../context/ThemeContext";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "../../context/AuthContext";
import { useShop } from "../../context/ShopContext";
import { supabase } from "../../lib/supabase";
import {
  Page,
  Btn,
  Field,
  Choices,
  Row,
  Panel,
  T,
  ServiceCard,
  useTask,
} from "./ui";
import {
  listings,
  result,
  table,
  useResource,
  fields,
  action,
  pickMedia,
} from "./api";
import {
  rankServices,
  coordinates,
  money,
  dayText,
  timeText,
  rating,
  clock,
} from "./model";

const interestsKey = (user) =>
  "tagit.services.interests." + (user?.id || "guest");
export async function interests(user) {
  try {
    return JSON.parse((await AsyncStorage.getItem(interestsKey(user))) || "[]");
  } catch {
    return [];
  }
}
export function Services({ route, navigation: nav }) {
  const { user } = useAuth(),
    { followedSellers } = useShop();
  const { sellerId, query: initial = "" } = route.params || {};
  const [query, setQuery] = useState(initial),
    [category, setCategory] = useState("All"),
    [mode, setMode] = useState("Any"),
    [area, setArea] = useState(route.params?.location || ""),
    [gps, setGps] = useState(""),
    [limit, setLimit] = useState(100);
  const state = useResource(
    () =>
      Promise.all([
        listings({ sellerId, limit }),
        result(table("categories").select("*")),
        interests(user),
      ]),
    [sellerId, limit, user?.id],
  );
  const [rows = [], categories = [], recent = []] = state.data || [];
  useAssistantActions({
    "services.query":aiField("Service search",query,setQuery),
    "services.location":aiField("Service area",area,setArea),
  });
  const matches = useMemo(
    () =>
      rankServices(rows, {
        category: category === "All" ? null : category,
        mode: mode === "Any" ? null : mode,
        query,
        area,
        origin: coordinates(gps),
        following: followedSellers,
        interests: recent,
      }),
    [rows, category, mode, query, area, gps, followedSellers, recent],
  );
  return (
    <Page title="Find a service" state={state} list maxWidth={1120}>
      <Directory
        nav={nav}
        user={user}
        state={state}
        matches={matches}
        categories={categories}
        search={{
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
        }}
        loadMore={rows.length === limit ? () => setLimit((n) => n + 100) : null}
      />
    </Page>
  );
}

export function ServiceDetail({ route, navigation: nav }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false),
    [error, setError] = useState("");
  const { colors: c } = useTheme();
  const { id } = route.params,
    { user } = useAuth(),
    { working, run } = useTask(setError);
  const state = useResource(async () => {
    const x = await result(
      supabase
        .from("express_services")
        .select(fields)
        .eq("id", id)
        .eq("status", "active")
        .single(),
    );
    if (user && x.pricing === "after_service")
      x.bookingFee = await result(supabase.rpc("booking_fee", { listing: id }));
    const recent = await interests(user);
    AsyncStorage.setItem(
      interestsKey(user),
      JSON.stringify(
        [x.category, ...recent.filter((c) => c !== x.category)].slice(0, 5),
      ),
    ).catch(() => {});
    const similar = await result(
      supabase
        .from("express_services")
        .select(fields)
        .eq("category", x.category)
        .eq("status", "active")
        .neq("id", id)
        .limit(3),
    );
    return { x, similar };
  }, [id, user?.id]);
  const { x, similar } = state.data || {};
  const [mode, setMode] = useState(""),
    [pack, setPack] = useState(""),
    [date, setDate] = useState(dayText(Date.now())),
    [slot, setSlot] = useState(""),
    [notes, setNotes] = useState(""),
    [photos, setPhotos] = useState([]),
    [week, setWeek] = useState(0);
  const [pin, setPin] = useState(null);
  const home = (mode || x?.area?.modes?.[0]) === "Home visit";
  const quote = useRoutes(
    open && home && pin && user ? { serviceId: id, pin } : null,
    user?.id,
  );
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, n) =>
        dayText(Date.now() + (week * 7 + n) * 86400000),
      ),
    [week],
  );
  const slots = useResource(
    async () =>
      !open
        ? null
        : {
            date,
            times: await result(
              supabase.rpc("service_slots", { sid: id, day: date }),
            ),
          },
    [id, date, open],
  );
  const times = slots.data?.date === date ? slots.data.times : [];
  const selected =
    x?.packages?.find((p) => p.label === pack) || x?.packages?.[0];
  const byQuote = ["starting", "quote"].includes(x?.pricing);
  const feeOnly = x?.pricing === "after_service";
  useAssistantActions(!x||working||open?{}:{
    "service.notes":aiField("Draft booking instructions",notes,setNotes),
    "service.mode":aiChoice("Service mode",mode,setMode,x.area?.modes||[]),
    "service.package":aiChoice("Package",pack,setPack,x.packages?.map(p=>p.label)||[]),
    "service.date":aiChoice("Appointment date",date,v=>{setDate(v);setSlot("")},days),
    "service.book":{label:"Open booking for review",run:()=>{setError("");setOpen(true)},stop:true},
  });
  const finishDisabled = working || (feeOnly && !!user && !(x.bookingFee > 0));
  const send = (op) =>
    run(async () => {
      setError("");
      if (!user) {
        setOpen(false);
        return nav.navigate("Auth", {
          redirectTo: "ServiceDetail",
          redirectParams: { id },
        });
      }
      if (!times.includes(slot)) throw Error("Choose an available time");
      if (op === "request_quote" && !notes.trim())
        throw Error("Describe the job for your provider");
      if (home && !quote.data)
        throw Error(
          quote.error || "Choose a visit pin and wait for the estimate",
        );
      const data = await action(op, {
        ...(home ? { visit_pin: pin, quote_id: quote.data.id } : {}),
        service_id: id,
        booking_fee: x.bookingFee,
        mode: mode || x.area.modes[0],
        starts_at: slot,
        package_id: selected?.id,
        notes,
        photos,
      });
      setOpen(false);
      nav.replace("Bookings", {
        bookingId: data.id,
        checkout: data.checkout === true,
      });
    });
  return (
    <Page
      title="Service details"
      footer={
        x && (
          <View
            style={{
              borderTopWidth: 1,
              borderColor: c.border,
              paddingHorizontal: 16,
              paddingVertical: 10,
              backgroundColor: c.surface,
            }}
          >
            <Btn
              icon="calendar-outline"
              onPress={() => {
                setError("");
                setOpen(true);
              }}
            >
              Book
            </Btn>
          </View>
        )
      }
      state={state}
      working={working}
      onBack={() => (nav.canGoBack() ? nav.goBack() : nav.navigate("Main"))}
    >
      {x && (
        <>
          <ServiceOverview
            key={x.id}
            service={x}
            onProfile={() => nav.navigate("Store", { seller: x.seller })}
            onChat={() =>
              nav.navigate(user ? "Chat" : "Auth", { seller: x.seller })
            }
          />
          <Modal
            visible={open}
            transparent
            animationType="slide"
            onRequestClose={() => !working && setOpen(false)}
          >
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : undefined}
              style={{
                flex: 1,
                justifyContent: "flex-end",
                backgroundColor: "#0008",
                paddingTop: insets.top + 16,
              }}
            >
              <Pressable
                accessibilityLabel="Dismiss booking"
                disabled={working}
                onPress={() => setOpen(false)}
                style={{ flex: 1 }}
              />
              <View
                style={{
                  alignSelf: "center",
                  width: "100%",
                  maxWidth: 680,
                  maxHeight: "94%",
                  backgroundColor: c.background,
                  borderTopLeftRadius: 24,
                  borderTopRightRadius: 24,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    padding: 16,
                    gap: 12,
                    backgroundColor: c.surface,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <T big>Book a service</T>
                    <T muted numberOfLines={1}>
                      {x.title}
                    </T>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close booking"
                    disabled={working}
                    onPress={() => setOpen(false)}
                    style={{ padding: 10 }}
                  >
                    <Ionicons name="close" size={24} color={c.dark} />
                  </Pressable>
                </View>
                {!!error && (
                  <T
                    accessibilityRole="alert"
                    style={{ padding: 12, color: c.primary }}
                  >
                    {error}
                  </T>
                )}
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{
                    gap: 12,
                    padding: 14,
                    paddingBottom: insets.bottom + 24,
                  }}
                >
                  {!!x.packages.length && (
                    <Panel>
                      <T bold>Packages</T>
                      {x.packages.map((p) => (
                        <Btn
                          key={p.id}
                          secondary={p.id !== selected.id}
                          onPress={() => setPack(p.label)}
                        >
                          {p.label} · {money(p.price)}
                        </Btn>
                      ))}
                    </Panel>
                  )}
                  <Panel>
                    <T big>Choose an appointment</T>
                    <T bold>Service location</T>
                    <Choices
                      values={x.area.modes}
                      value={mode || x.area.modes[0]}
                      set={setMode}
                    />
                    {home ? (
                      <>
                        <T>
                          Confirm the visit location.{" "}
                          {x.pricing === "after_service"
                            ? "Pay any travel charge directly to the provider, separately from the Tagit fee."
                            : "Travel is added to the service price or accepted offer."}
                        </T>
                        <Picker value={pin} set={setPin} />
                        {!!pin && !!user && <Estimate quote={quote} />}
                      </>
                    ) : (
                      <Directions pin={x.area} />
                    )}
                    <T muted>
                      Ghana time ·{" "}
                      {x.hours
                        .map(
                          (h) =>
                            ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
                              h.weekday
                            ],
                        )
                        .join(", ")}{" "}
                      · {clock(x.hours[0].opens)}–{clock(x.hours[0].closes)}
                    </T>
                    <Row>
                      <Btn
                        disabled={!week}
                        secondary
                        onPress={() => {
                          setWeek(week - 1);
                          setDate(dayText(Date.now() + (week - 1) * 604800000));
                          setSlot("");
                        }}
                      >
                        Previous
                      </Btn>
                      <T bold>
                        {new Date(date + "T12:00:00Z").toLocaleDateString(
                          "en-GB",
                          {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            timeZone: "UTC",
                          },
                        )}
                      </T>
                      <Btn
                        disabled={week >= 12}
                        secondary
                        onPress={() => {
                          setWeek(week + 1);
                          setDate(dayText(Date.now() + (week + 1) * 604800000));
                          setSlot("");
                        }}
                      >
                        Next week
                      </Btn>
                    </Row>
                    <ScrollView
                      key={week}
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 7 }}
                    >
                      {days.map((d) => {
                        const day = new Date(d + "T12:00:00Z");
                        const chosen = date === d;
                        return (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityState={{ selected: chosen }}
                            accessibilityLabel={d}
                            key={d}
                            onPress={() => {
                              setDate(d);
                              setSlot("");
                            }}
                            style={{
                              alignItems: "center",
                              paddingVertical: 10,
                              width: 56,
                              borderRadius: 15,
                              borderWidth: 1,
                              borderColor: chosen ? c.primary : c.border,
                              backgroundColor: chosen ? c.primary : c.surface,
                            }}
                          >
                            <T
                              style={{
                                fontSize: 12,
                                color: chosen ? "white" : c.muted,
                              }}
                            >
                              {
                                [
                                  "Sun",
                                  "Mon",
                                  "Tue",
                                  "Wed",
                                  "Thu",
                                  "Fri",
                                  "Sat",
                                ][day.getUTCDay()]
                              }
                            </T>
                            <T big style={{ color: chosen ? "white" : c.dark }}>
                              {day.getUTCDate()}
                            </T>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                    <T bold>Available times</T>
                    {slots.busy ? (
                      <T>Checking availability…</T>
                    ) : slots.error ? (
                      <Btn onPress={slots.reload}>Retry availability</Btn>
                    ) : times.length ? (
                      <Row>
                        {times.map((t) => (
                          <Btn
                            key={t}
                            secondary={slot !== t}
                            onPress={() => setSlot(t)}
                          >
                            {timeText(t)}
                          </Btn>
                        ))}
                      </Row>
                    ) : (
                      <T muted>No openings. Choose another day.</T>
                    )}
                    <Field
                      multi
                      label="Job details"
                      placeholder="Describe the work and any special requests"
                      value={notes}
                      set={setNotes}
                    />
                    {photos.map((p, i) => (
                      <Btn
                        secondary
                        key={p}
                        onPress={() => setPhotos(photos.filter((v) => v !== p))}
                      >
                        Remove photo {i + 1}
                      </Btn>
                    ))}
                    {user && photos.length < 4 && (
                      <Btn
                        secondary
                        disabled={working}
                        icon="camera-outline"
                        onPress={() =>
                          run(async () => {
                            const path = await pickMedia({
                              privateUser: user.id,
                            });
                            if (path) setPhotos([...photos, path]);
                          })
                        }
                      >
                        Attach job photo
                      </Btn>
                    )}
                    {x.pricing === "after_service" && (
                      <T>
                        Pay Tagit’s booking fee now to send your request. This
                        does not reduce the service price. Pay the provider
                        directly after the job, including any travel charge. If
                        the provider cancels, Tagit processes a refund. Mobile
                        Money refunds may require manual review.
                      </T>
                    )}
                    {!feeOnly && !byQuote && (
                      <Btn
                        secondary
                        disabled={working}
                        onPress={() => send("request_quote")}
                      >
                        Request a quote
                      </Btn>
                    )}
                    <T muted>
                      {feeOnly
                        ? "Your provider confirms the time after payment."
                        : "Your provider confirms the time before you pay."}{" "}
                      {x.pricing === "hourly"
                        ? "Each booking covers one hour."
                        : x.pricing === "daily"
                          ? "Each booking covers one working day."
                          : ""}
                    </T>
                  </Panel>
                  <T bold style={{ textAlign: "center" }}>
                    {feeOnly
                      ? !user
                        ? "Sign in to see the booking fee"
                        : x.bookingFee > 0
                          ? "Tagit booking fee · " + money(x.bookingFee)
                          : "Bookings unavailable"
                      : byQuote
                        ? "Your provider will send a quote"
                        : "Service price · " +
                          money(selected?.price || x.price)}
                  </T>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: finishDisabled,
                      busy: working,
                    }}
                    disabled={finishDisabled}
                    onPress={() => send(byQuote ? "request_quote" : "book")}
                    style={({ pressed }) => ({
                      width: "100%",
                      minHeight: 58,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: c.primary,
                      borderRadius: 18,
                      opacity: finishDisabled ? 0.45 : pressed ? 0.75 : 1,
                    })}
                  >
                    <T
                      bold
                      style={{
                        fontSize: 18,
                        lineHeight: 24,
                        color: c.onPrimary,
                      }}
                    >
                      Finish
                    </T>
                  </Pressable>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </Modal>
          <T big>Customer reviews {rating(x) ? "· ★ " + rating(x) : ""}</T>
          {!x.reviews.length && <T muted>No reviews yet</T>}
          {x.reviews.map((r, i) => (
            <Panel key={i}>
              <T bold>★ {r.rating} · Verified booking</T>
              <T>{r.comment}</T>
            </Panel>
          ))}
          {!!similar.length && <T big>Similar services</T>}
          {similar.map((item) => (
            <ServiceCard key={item.id} service={item} />
          ))}
        </>
      )}
    </Page>
  );
}
