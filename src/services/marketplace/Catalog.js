import { Picker, Directions, Estimate, useRoutes } from "../../maps/Location";
import { useState, useMemo } from "react";
import Directory from "./Directory";
import { View, ScrollView, Pressable, Linking } from "react-native";
import { Image } from "expo-image";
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
  ShareService,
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
  priceLabel,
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
  const { id } = route.params,
    { user } = useAuth(),
    { working, run } = useTask();
  const state = useResource(async () => {
    const x = await result(
      supabase
        .from("express_services")
        .select(fields)
        .eq("id", id)
        .eq("status", "active")
        .single(),
    );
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
    home && pin && user ? { serviceId: id, pin } : null,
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
    async () => ({
      date,
      times: await result(
        supabase.rpc("service_slots", { sid: id, day: date }),
      ),
    }),
    [id, date],
  );
  const times = slots.data?.date === date ? slots.data.times : [];
  const selected =
    x?.packages?.find((p) => p.label === pack) || x?.packages?.[0];
  const send = (op) =>
    run(async () => {
      if (!user)
        return nav.navigate("Auth", {
          redirectTo: "ServiceDetail",
          redirectParams: { id },
        });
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
        mode: mode || x.area.modes[0],
        starts_at: slot,
        package_id: selected?.id,
        notes,
        photos,
      });
      nav.replace("Bookings", { bookingId: data.id });
    });
  return (
    <Page
      title="Service details"
      state={state}
      working={working}
      onBack={() => (nav.canGoBack() ? nav.goBack() : nav.navigate("Main"))}
    >
      {x && (
        <>
          {!!x.media.length && (
            <ScrollView horizontal>
              {x.media.map((uri) => (
                <Pressable key={uri} onPress={() => Linking.openURL(uri)}>
                  <Image
                    source={uri}
                    style={{
                      width: 300,
                      height: 225,
                      borderRadius: 16,
                      marginRight: 8,
                    }}
                    contentFit="cover"
                  />
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!!x.video && (
            <Btn secondary icon="play" onPress={() => Linking.openURL(x.video)}>
              Watch portfolio video
            </Btn>
          )}
          <T muted>{[x.category, x.specialty].filter(Boolean).join(" · ")}</T>
          <T big>{x.title}</T>
          <T bold>
            {priceLabel(x)} · {x.duration} min{" "}
            {x.deposit > 0 ? "· " + x.deposit + "% deposit" : ""}
          </T>
          <Panel>
            <T bold>
              {x.seller?.name}
              {x.seller?.is_verified ||
              x.seller?.plan?.verification === "approved"
                ? " ✓ Verified"
                : ""}
            </T>
            <T>
              {x.area.location || "Online"}
              {x.area.radius ? " · " + x.area.radius + " km coverage" : ""}
            </T>
            <Row>
              <Btn
                secondary
                onPress={() => nav.navigate("Store", { seller: x.seller })}
              >
                Provider profile
              </Btn>
              <Btn
                secondary
                icon="chatbubble-outline"
                onPress={() =>
                  nav.navigate(user ? "Chat" : "Auth", { seller: x.seller })
                }
              >
                Chat
              </Btn>
            </Row>
          </Panel>
          <T>{x.description}</T>
          {!!x.requirements && <T bold>Before booking · {x.requirements}</T>}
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
            <Choices
              values={x.area.modes}
              value={mode || x.area.modes[0]}
              set={setMode}
            />
            {home ? (
              <>
                <T>
                  Confirm the visit location. Travel is added to the service
                  price or accepted offer.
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
              <T bold>{date}</T>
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
            <Row>
              {days.map((d) => (
                <Btn
                  key={d}
                  secondary={date !== d}
                  onPress={() => {
                    setDate(d);
                    setSlot("");
                  }}
                >
                  {d.slice(5)}
                </Btn>
              ))}
            </Row>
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
                    const path = await pickMedia({ privateUser: user.id });
                    if (path) setPhotos([...photos, path]);
                  })
                }
              >
                Attach job photo
              </Btn>
            )}
            {!["starting", "quote"].includes(x.pricing) && (
              <Btn disabled={working} onPress={() => send("book")}>
                Request booking · {money(selected?.price || x.price)}
              </Btn>
            )}
            <Row>
              <Btn
                secondary={!["starting", "quote"].includes(x.pricing)}
                disabled={working}
                onPress={() => send("request_quote")}
              >
                Request a quote
              </Btn>
              <ShareService service={x} />
            </Row>
            <T muted>
              Your provider confirms the time before you pay. Hourly and daily
              listings cover one hour or one working day per booking.
            </T>
          </Panel>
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
