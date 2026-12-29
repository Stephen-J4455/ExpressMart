import { aiField } from "../../hooks/useAssistantActions";
import { useAssistantActions } from "../../hooks/useAssistantActions";
import { Picker } from "../../maps/Location";
import { ScrollView, View, Pressable, Keyboard } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../context/ThemeContext";
import { useState } from "react";
import { Image } from "expo-image";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../../lib/supabase";
import {
  Page,
  Btn,
  Field,
  Choices,
  Row,
  Panel,
  T,
  ShareService,
  useTask,
} from "./ui";
import {
  listings,
  result,
  table,
  useResource,
  action,
  pickMedia,
  payment,
} from "./api";
import {
  current,
  priceLabel,
  serviceStepError,
  sessionLength,
  money,
  clock,
  minutes,
  coordinates,
  dayText,
} from "./model";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const benefits = {
  featured: "Featured · 7 days",
  sponsored: "Sponsored Home placement · 7 days",
  premium: "Premium provider · 30 days",
  verification: "Verification review",
};
export function ServiceStudio({ navigation: nav, route }) {
  const { user } = useAuth(),
    { working, run } = useTask();
  const [edit, setEdit] = useState(route.params?.create ? {} : null);
  const state = useResource(async () => {
    const seller = await result(
      supabase
        .from("express_sellers")
        .select("id,name,payment_account")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
    );
    if (!seller) return {};
    const [rows, categories, rates, payments] = await Promise.all([
      listings({ sellerId: seller.id, manage: true, limit: 1000 }),
      result(table("categories").select("*")),
      result(table("settings").select("*").single()),
      result(
        table("payments")
          .select("*")
          .eq("payer", user.id)
          .neq("purpose", "booking")
          .eq("status", "pending"),
      ),
    ]);
    return { seller, rows, categories, rates, payments };
  }, [user?.id]);
  const { seller, rows, categories, rates, payments } = state.data || {};
  const active = rows?.find((row) => row.status === "active");
  const plan = active?.seller?.plan;
  function purchase(purpose, listing) {
    const providerWide = purpose === "verification" || purpose === "premium";
    if (
      !listing ||
      !(rates[purpose] > 0) ||
      payments.some(
        (p) =>
          p.purpose === purpose &&
          (providerWide || p.service_id === listing.id),
      )
    )
      return null;
    if (
      purpose === "verification" &&
      (listing.seller?.is_verified ||
        ["approved", "requested"].includes(plan?.verification))
    )
      return null;
    return (
      <Btn
        secondary
        disabled={working}
        onPress={() =>
          run(async () => {
            await payment({ action: "start", service_id: listing.id, purpose });
            state.reload();
          })
        }
      >
        {benefits[purpose]} · {money(rates[purpose])}
      </Btn>
    );
  }
  useAssistantActions(!edit&&seller?{"studio.new":{label:"New service draft",seller:true,run:()=>setEdit({})}}:{});
  if (edit && seller)
    return (
      <Editor
        feeEnabled={rates.booking_fee > 0}
        seller={seller}
        item={edit}
        categories={categories}
        close={(saved) => {
          setEdit(null);
          if (saved) state.reload();
        }}
      />
    );
  return (
    <Page title="Service studio" state={state} working={working}>
      {state.data && !seller && (
        <Panel>
          <T>Register an active store before offering services.</T>
          <Btn onPress={() => nav.navigate("StoreRegistration")}>
            Register store
          </Btn>
        </Panel>
      )}
      {seller && (
        <>
          <T big>{seller.name}</T>
          <Row>
            <Btn icon="add" onPress={() => setEdit({})}>
              Offer a service
            </Btn>
            <Btn
              secondary
              onPress={() => nav.navigate("Bookings", { provider: true })}
            >
              Requests & bookings
            </Btn>
          </Row>
          <T muted>
            Listings are reviewed before publication. For services paid through
            Tagit, commission is {rates.commission}% per payment. Price after
            service uses only a customer booking fee.{" "}
            {seller.payment_account
              ? "Payouts use your registered account."
              : "Connect a Paystack account to receive payments."}
          </T>
          {active &&
            (rates.premium > 0 ||
              rates.verification > 0 ||
              current(plan?.premium_until) ||
              ["requested", "approved", "rejected"].includes(
                plan?.verification,
              )) && (
              <Panel>
                <T bold>Provider upgrades</T>
                <T muted>
                  Premium boosts all your listings for 30 days. Renew manually.
                </T>
                {current(plan?.premium_until) && (
                  <T>Premium until {dayText(plan.premium_until)}</T>
                )}
                {purchase("premium", active)}
                {active.seller?.is_verified ||
                plan?.verification === "approved" ? (
                  <T>✓ Verified provider</T>
                ) : plan?.verification === "requested" ? (
                  <T>Verification pending admin review</T>
                ) : (
                  <>
                    {plan?.verification === "rejected" && (
                      <T>Verification declined</T>
                    )}
                    {rates.verification > 0 && (
                      <T muted>
                        Payment covers a review. Approval is required for the
                        verified badge.
                      </T>
                    )}
                    {purchase("verification", active)}
                  </>
                )}
              </Panel>
            )}
          {payments.map((p) => (
            <Panel key={p.reference}>
              <T>
                {benefits[p.purpose]} · {money(p.amount)}
              </T>
              <Row>
                <Btn
                  secondary
                  onPress={() =>
                    run(async () => {
                      await payment({
                        action: "verify",
                        reference: p.reference,
                      });
                      state.reload();
                    }, "Payment verified")
                  }
                >
                  Check payment
                </Btn>
                <Btn
                  onPress={() =>
                    run(() =>
                      payment({
                        action: "start",
                        service_id: p.service_id,
                        purpose: p.purpose,
                      }),
                    )
                  }
                >
                  Resume
                </Btn>
              </Row>
            </Panel>
          ))}
          {rows.map((x) => (
            <Panel key={x.id}>
              <T muted>
                {x.status.toUpperCase()} · {x.category}
              </T>
              <T big>{x.title}</T>
              <T bold>{priceLabel(x)}</T>
              <Row>
                {x.status !== "blocked" && (
                  <Btn secondary onPress={() => setEdit(x)}>
                    Edit
                  </Btn>
                )}
                {["active", "paused"].includes(x.status) && (
                  <Btn
                    secondary
                    onPress={() =>
                      run(async () => {
                        await action("pause", { service_id: x.id });
                        state.reload();
                      })
                    }
                  >
                    {x.status === "active" ? "Pause" : "Resume"}
                  </Btn>
                )}
                {x.status === "active" && (
                  <Btn
                    secondary
                    onPress={() => nav.navigate("ServiceDetail", { id: x.id })}
                  >
                    Preview
                  </Btn>
                )}
                {x.status === "active" && <ShareService service={x} />}
              </Row>
              {x.status === "active" && (
                <>
                  {current(x.featured_until) && (
                    <T>Featured until {dayText(x.featured_until)}</T>
                  )}
                  {current(x.sponsored_until) && (
                    <T>Sponsored until {dayText(x.sponsored_until)}</T>
                  )}
                  {(rates.featured > 0 || rates.sponsored > 0) && (
                    <T muted>
                      Promote this listing for 7 days. Sponsored gets higher
                      priority in the home feed.
                    </T>
                  )}
                  {purchase("featured", x)}
                  {purchase("sponsored", x)}
                </>
              )}
            </Panel>
          ))}
        </>
      )}
    </Page>
  );
}

const steps = [
  ["Details", "Describe your service", "briefcase-outline"],
  ["Portfolio", "Show your work", "images-outline"],
  ["Pricing", "Set your rates", "pricetag-outline"],
  ["Location", "Where do you work?", "location-outline"],
  ["Availability", "Set your working hours", "calendar-outline"],
  ["Review", "Review your listing", "checkmark-circle-outline"],
];
const pricingLabels = {
  fixed: "Fixed price",
  starting: "Starting price",
  hourly: "Hourly",
  daily: "Daily",
  quote: "By quote",
  after_service: "Price after service",
  packages: "Packages",
};

function Editor({ feeEnabled, seller, item: x, categories, close }) {
  const { working, run } = useTask();
  const [f, set] = useState(() => ({
    title: x.title || "",
    description: x.description || "",
    requirements: x.requirements || "",
    category: x.category || "",
    specialty: x.specialty || "",
    pricing: x.pricing || "fixed",
    price: x.price || "",
    duration: x.duration || 60,
    deposit: x.deposit || 0,
    packages: x.packages?.length ? x.packages : [{ label: "Basic", price: "" }],
    media: x.media || [],
    video: x.video || "",
    modes: x.area?.modes || ["On site"],
    location: x.area?.location || "",
    radius: x.area?.radius || 0,
    point:
      x.area?.latitude != null
        ? [x.area.latitude, x.area.longitude].join(", ")
        : "",
    days: x.hours?.map((h) => weekdays[h.weekday]) || weekdays.slice(1, 6),
    opens: clock(x.hours?.[0]?.opens ?? 540),
    closes: clock(x.hours?.[0]?.closes ?? 1020),
  }));
  const { colors: c, isDark } = useTheme();
  const accent = isDark ? "#ff98b2" : "#b3204c";
  const [index, go] = useState(0);
  const [dirty, mark] = useState(false);
  const [discard, ask] = useState(false);
  const [error, warn] = useState("");
  const [editing, returnToReview] = useState(false);
  const [step, heading, icon] = steps[index];
  const last = steps.length - 1;
  const point = coordinates(f.point);
  function visit(i) {
    Keyboard.dismiss();
    warn("");
    ask(false);
    go(i);
  }
  function back() {
    if (working) return;
    if (discard) return ask(false);
    if (index > 0) return visit(index - 1);
    if (dirty) ask(true);
    else close(false);
  }
  usePreventRemove(true, back);
  function next() {
    if (working) return;
    const message = serviceStepError(step, f);
    if (message) return warn(message);
    if (editing || index === last) {
      const invalid = steps.findIndex(([key]) => serviceStepError(key, f));
      if (invalid !== -1) {
        visit(invalid);
        warn(serviceStepError(steps[invalid][0], f));
        return;
      }
      if (index === last) return save();
      returnToReview(false);
      visit(last);
      return;
    }
    visit(index + 1);
  }
  const change = (key) => (v) => {
    mark(true);
    warn("");
    ask(false);
    set((prev) => ({ ...prev, [key]: v }));
  };
  useAssistantActions(working?{}:Object.fromEntries(["title","description","requirements","specialty"].map(key=>[
    "studio."+key,aiField("Draft service "+key,f[key],change(key),{seller:true})
  ])));
  const field = (key, label, props = {}) => (
    <Field label={label} value={f[key]} set={change(key)} {...props} />
  );
  const choices = (key, values, multiple = false) => (
    <Choices
      values={values}
      multiple={multiple}
      value={f[key]}
      set={change(key)}
    />
  );
  function upload(video) {
    run(async () => {
      const url = await pickMedia({ video });
      if (url)
        change(video ? "video" : "media")(video ? url : [...f.media, url]);
    });
  }
  const save = () =>
    run(async () => {
      const opens = minutes(f.opens),
        closes = minutes(f.closes);
      await action("save", {
        ...f,
        opens,
        closes,
        service_id: x.id,
        seller_id: seller.id,
        latitude: point?.[0],
        longitude: point?.[1],
        days: f.days.map((d) => weekdays.indexOf(d)),
        duration: sessionLength(f),
      });
      close(true);
    }, "Submitted for review");
  const summaries =
    step === "Review"
      ? [
          [
            f.title,
            f.category,
            f.specialty,
            f.description,
            f.requirements && "Requirements · " + f.requirements,
          ],
          [f.media.length + " photos" + (f.video ? " · 1 video" : "")],
          [
            pricingLabels[f.pricing],
            ...(f.pricing === "packages"
              ? f.packages.map((p) => p.label + " · " + money(p.price))
              : [priceLabel(f)]),
            f.pricing === "after_service"
              ? "Customer pays Tagit a booking fee"
              : f.deposit + "% deposit",
          ],
          [
            f.modes.join(" · "),
            f.location,
            f.radius + " km coverage",
            f.point && "Public pin · " + f.point,
          ],
          [
            weekdays.filter((d) => f.days.includes(d)).join(", "),
            f.opens + " – " + f.closes + " Ghana time",
            sessionLength(f) + " min per session",
          ],
        ]
      : [];
  return (
    <Page
      title={x.id ? "Edit service" : "Offer a service"}
      working={working}
      list
      onBack={back}
    >
      <View style={{ paddingHorizontal: 18, gap: 10, paddingBottom: 14 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <T bold style={{ color: accent }}>
            Step {index + 1} of {steps.length} · {step}
          </T>
          <Pressable
            disabled={working}
            hitSlop={8}
            onPress={() => (dirty ? ask(true) : close(false))}
          >
            <T muted bold>
              Exit
            </T>
          </Pressable>
        </View>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: steps.length, now: index + 1 }}
          style={{ flexDirection: "row", gap: 5 }}
        >
          {steps.map(([name], i) => (
            <View
              key={name}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 6,
                backgroundColor: i <= index ? c.primary : c.border,
              }}
            />
          ))}
        </View>
      </View>
      <ScrollView
        key={step}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 16, padding: 18, paddingTop: 8 }}
      >
        <Row>
          <View
            style={{
              backgroundColor: c.surfaceAlpha,
              borderRadius: 16,
              padding: 12,
            }}
          >
            <Ionicons name={icon} size={24} color={accent} />
          </View>
          <T big style={{ flex: 1 }}>
            {heading}
          </T>
        </Row>
        {step === "Details" && (
          <>
            {field("title", "Service title")}
            {field("description", "Description", { multi: true })}
            <T bold>Category</T>
            {choices(
              "category",
              categories.map((c) => c.name),
            )}
            {field("specialty", "Specialty", {
              placeholder: categories.find((c) => c.name === f.category)
                ?.examples,
            })}
            {field("requirements", "Booking requirements", { multi: true })}
          </>
        )}
        {step === "Portfolio" && (
          <>
            <T muted>
              Optional · Add up to eight photos and one video. The first photo
              is your cover. Upload only work you have permission to share.
            </T>
            {f.media.map((uri, i) => (
              <Row key={uri}>
                <Image
                  source={uri}
                  style={{ width: 120, height: 82, borderRadius: 12 }}
                />
                <Btn
                  secondary
                  onPress={() =>
                    change("media")(f.media.filter((v) => v !== uri))
                  }
                >
                  Remove {i + 1}
                </Btn>
              </Row>
            ))}
            <Row>
              {f.media.length < 8 && (
                <Btn disabled={working} secondary onPress={() => upload(false)}>
                  Add photo
                </Btn>
              )}
              <Btn
                secondary
                disabled={working}
                onPress={() => (f.video ? change("video")("") : upload(true))}
              >
                {f.video ? "Remove video" : "Add video"}
              </Btn>
            </Row>
          </>
        )}
        {step === "Pricing" && (
          <>
            <T muted>Choose how customers pay for this service.</T>
            <Row>
              {Object.entries(pricingLabels)
                .filter(([key]) => key !== "after_service" || feeEnabled)
                .map(([value, label]) => (
                  <Btn
                    key={value}
                    secondary={f.pricing !== value}
                    onPress={() => change("pricing")(value)}
                  >
                    {label}
                  </Btn>
                ))}
            </Row>
            {!["packages", "quote", "after_service"].includes(f.pricing) &&
              field("price", "Price in GH₵", { number: true })}
            {["quote", "starting"].includes(f.pricing) && (
              <T muted>Customers request a quote before confirming.</T>
            )}
            {f.pricing === "packages" && (
              <>
                {f.packages.map((p, i) => (
                  <Panel key={i}>
                    {["label", "price"].map((k) => (
                      <Field
                        key={k}
                        label={k === "label" ? "Package name" : "Price in GH₵"}
                        number={k === "price"}
                        value={p[k]}
                        set={(v) =>
                          change("packages")(
                            f.packages.map((a, j) =>
                              i === j ? { ...a, [k]: v } : a,
                            ),
                          )
                        }
                      />
                    ))}
                    {f.packages.length > 1 && (
                      <Btn
                        secondary
                        onPress={() =>
                          change("packages")(
                            f.packages.filter((_, j) => j !== i),
                          )
                        }
                      >
                        Remove package
                      </Btn>
                    )}
                  </Panel>
                ))}
                <Btn
                  secondary
                  onPress={() =>
                    change("packages")([
                      ...f.packages,
                      { label: "", price: "" },
                    ])
                  }
                >
                  Add package
                </Btn>
              </>
            )}
            {f.pricing === "after_service" ? (
              <T muted>
                Tagit keeps the booking fee. Collect the full service price and
                any travel charges directly from the customer after the job.
              </T>
            ) : (
              field("deposit", "Deposit percentage · 0 to 100", {
                number: true,
              })
            )}
          </>
        )}
        {step === "Location" && (
          <>
            <T muted>Select all that apply. Any pin you add will be public.</T>
            {choices("modes", ["Online", "On site", "Home visit"], true)}
            {field("location", "Town or neighbourhood")}
            {field("radius", "Coverage radius in km", { number: true })}
            <Picker
              label="Public service pin"
              value={point ? { latitude: point[0], longitude: point[1] } : null}
              set={(p) =>
                change("point")(p ? p.latitude + ", " + p.longitude : "")
              }
            />
            {field("point", "Public business coordinates · optional", {
              placeholder: "Latitude, longitude",
            })}
          </>
        )}
        {step === "Availability" && (
          <>
            <T bold>Working days · Ghana time</T>
            <T muted>The same hours apply to each selected day.</T>
            {choices("days", weekdays, true)}
            {field("opens", "Opens · HH:MM")}
            {field("closes", "Closes · HH:MM")}
            {!["hourly", "daily"].includes(f.pricing) &&
              field("duration", "Session minutes · 15 to 720", {
                number: true,
              })}
          </>
        )}
        {step === "Review" && (
          <>
            <T muted>
              {seller.name} ·{" "}
              {x.id
                ? "Submitting changes sends this listing back for approval."
                : "Your service will appear after approval."}
            </T>
            {summaries.map((lines, i) => (
              <Panel key={steps[i][0]}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <T bold>{steps[i][0]}</T>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={"Edit " + steps[i][0]}
                    disabled={working}
                    hitSlop={8}
                    onPress={() => {
                      returnToReview(true);
                      visit(i);
                    }}
                  >
                    <T bold style={{ color: accent }}>
                      Edit
                    </T>
                  </Pressable>
                </View>
                {i === 1 && f.media.length > 0 && (
                  <Row>
                    {f.media.map((uri, j) => (
                      <Image
                        key={j}
                        source={uri}
                        style={{ height: 64, width: 64, borderRadius: 10 }}
                      />
                    ))}
                  </Row>
                )}
                {lines.filter(Boolean).map((line, j) => (
                  <T key={j} muted={j > 0}>
                    {line}
                  </T>
                ))}
              </Panel>
            ))}
          </>
        )}
      </ScrollView>
      <View
        style={{
          padding: 16,
          borderTopWidth: 1,
          borderColor: c.border,
          gap: 10,
        }}
      >
        {discard ? (
          <>
            <T bold>Discard your unsaved changes?</T>
            <Row>
              <Btn secondary onPress={() => ask(false)}>
                Keep editing
              </Btn>
              <Btn onPress={() => close(false)}>Discard</Btn>
            </Row>
          </>
        ) : (
          <>
            {!!error && (
              <T accessibilityRole="alert" style={{ color: accent }}>
                {error}
              </T>
            )}
            <View style={{ flexDirection: "row", gap: 10 }}>
              {index > 0 && (
                <Btn secondary disabled={working} onPress={back}>
                  Back
                </Btn>
              )}
              <View style={{ flex: 1 }}>
                <Btn disabled={working} onPress={next}>
                  {index === last
                    ? "Submit for review"
                    : editing
                      ? "Return to review"
                      : index === last - 1
                        ? "Review listing"
                        : step === "Portfolio" && !f.video && !f.media.length
                          ? "Skip for now"
                          : "Continue"}
                </Btn>
              </View>
            </View>
          </>
        )}
      </View>
    </Page>
  );
}
