import { useAssistantActions,useAssistantScroll,aiChoice } from "../../hooks/useAssistantActions";
import { Directions } from "../../maps/Location";
import { Trip } from "../../maps/Trip";
import { useEffect, useRef, useState } from "react";
import { BookingPhotos } from "./BookingPhotos";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useTheme } from "../../context/ThemeContext";
import { FlatList, View, StyleSheet } from "react-native";
import { useNavigation } from "@react-navigation/native";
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
  useTask,
  styles,
} from "./ui";
import {
  result,
  table,
  useResource,
  action,
  payment,
  bookingFields,
} from "./api";
import { money, timeText } from "./model";

const historyStatuses = ["cancelled", "declined", "completed"];
const statusLabels = {
  awaiting_payment: "Awaiting payment",
  requested: "Requested",
  confirmed: "Confirmed",
  negotiating: "Discussing price",
  delivered: "Delivered",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  disputed: "In dispute",
};

function BookingSummary({ b, provider }) {
  const { colors: c } = useTheme();
  const [failed, setFailed] = useState(false);
  const image = b.service?.media?.[0] || b.seller?.avatar;
  const tone = ["confirmed", "completed", "delivered"].includes(b.status)
    ? c.success
    : ["cancelled", "declined"].includes(b.status)
      ? c.muted
      : b.status === "disputed"
        ? c.badgeDanger
        : c.primaryDark;
  const date = new Date(b.starts_at).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Accra",
  });
  return (
    <>
      <View style={card.line}>
        <View style={[card.cover, { backgroundColor: c.primary + "16" }]}>
          {image && !failed ? (
            <Image
              source={{ uri: image }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              onError={() => setFailed(true)}
            />
          ) : (
            <Ionicons
              name="briefcase-outline"
              size={28}
              color={c.primaryDark}
            />
          )}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={[card.badge, { backgroundColor: tone + "19" }]}>
            <View style={[card.dot, { backgroundColor: tone }]} />
            <T bold style={card.small}>
              {statusLabels[b.status] || b.status}
            </T>
          </View>
          <T big style={{ fontSize: 18, lineHeight: 23 }}>
            {b.title}
          </T>
          <T muted>
            {provider
              ? b.customer?.full_name || "Customer"
              : b.seller?.name || "Provider"}
            {b.package ? " · " + b.package : ""}
          </T>
        </View>
      </View>
      <View style={[card.schedule, { backgroundColor: c.borderAlpha }]}>
        <View style={card.line}>
          <Ionicons name="calendar-outline" size={18} color={c.primaryDark} />
          <T bold style={card.info}>
            {date}
          </T>
        </View>
        <View style={card.line}>
          <Ionicons name="time-outline" size={18} color={c.primaryDark} />
          <T style={card.info}>
            {timeText(b.starts_at)}–{timeText(b.ends_at)} GMT · {b.mode}
          </T>
        </View>
      </View>
    </>
  );
}
const card = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  cover: {
    width: 80,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    overflow: "hidden",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    borderRadius: 15,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  small: { fontSize: 12, lineHeight: 17, flexShrink: 1 },
  schedule: { padding: 12, gap: 6, borderRadius: 14 },
  info: { fontSize: 13, flex: 1 },
});

async function loadBookings(user, provider, bookingId) {
  let q = table("bookings")
    .select(bookingFields)
    .order("created_at", { ascending: false });
  if (bookingId) q = q.eq("id", bookingId);
  if (provider) {
    const stores = await result(
      supabase.from("express_sellers").select("id").eq("user_id", user.id),
    );
    q = q.in(
      "seller_id",
      stores.map((s) => s.id),
    );
  } else q = q.eq("customer_id", user.id);
  const rows = await result(q);
  const payments = provider
    ? []
    : await result(
        table("payments")
          .select("reference,booking_id,status")
          .eq("payer", user.id)
          .eq("purpose", "booking")
          .in("status", ["pending", "refund_pending"]),
      );
  return rows.map((b) => ({
    ...b,
    pending: payments.find(
      (p) => p.booking_id === b.id && p.status === "pending",
    ),
    refund: payments.find(
      (p) => p.booking_id === b.id && p.status === "refund_pending",
    ),
  }));
}
export function Bookings({ route, navigation: nav }) {
  const { user } = useAuth(),
    { bookingId, provider = false } = route.params || {};
  const state = useResource(
    () => loadBookings(user, provider, bookingId),
    [user?.id, provider, bookingId],
  );
  const [filter, setFilter] = useState("All");
  const showFilters = !bookingId && !provider;
  const aiScroll = useAssistantScroll();
  useAssistantActions(showFilters?{"bookings.filter":aiChoice("Booking status",filter,setFilter,["All","Active","History"])}:{});
  const rows = (state.data || []).filter(
    (b) =>
      !showFilters ||
      filter === "All" ||
      (filter === "History") === historyStatuses.includes(b.status),
  );
  return (
    <Page
      title={provider ? "Provider requests" : "My bookings"}
      state={state}
      list
    >
      <FlatList {...aiScroll}
        data={rows}
        onRefresh={state.reload}
        refreshing={!!state.busy && !!state.data}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Row>
              {bookingId && (
                <Btn
                  secondary
                  onPress={() => nav.replace("Bookings", { provider })}
                >
                  All bookings
                </Btn>
              )}
              <Btn
                secondary
                onPress={() =>
                  nav.navigate(provider ? "ServiceStudio" : "Services")
                }
              >
                {provider ? "My services" : "Find services"}
              </Btn>
            </Row>
            {showFilters && (
              <Choices
                values={["All", "Active", "History"]}
                value={filter}
                set={setFilter}
              />
            )}
          </View>
        }
        ListEmptyComponent={
          !state.busy && !state.error ? (
            <View style={{ alignItems: "center", paddingVertical: 36, gap: 6 }}>
              <T big>
                {showFilters && filter === "Active"
                  ? "No active bookings"
                  : showFilters && filter === "History"
                    ? "No past bookings"
                    : "No bookings yet"}
              </T>
              <T muted>
                {provider
                  ? "Customer requests will appear here."
                  : "Your service appointments will appear here."}
              </T>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <Booking
            b={item}
            provider={provider}
            refresh={state.reload}
            checkout={route.params?.checkout === true && item.id === bookingId}
          />
        )}
      />
    </Page>
  );
}

export function ChatBooking({ message, provider = false }) {
  const id = message.slice("SERVICE_BOOKING:".length);
  const [open, setOpen] = useState(false);
  if (!/^[\da-f-]{36}$/i.test(id)) return null;
  return (
    <View style={{ padding: 8 }}>
      <Btn secondary icon="calendar-outline" onPress={() => setOpen((v) => !v)}>
        {open ? "Close service request" : "View booking & negotiate"}
      </Btn>
      {open && <InlineBooking id={id} provider={provider} />}
    </View>
  );
}

function InlineBooking({ id, provider }) {
  const { user } = useAuth();
  const state = useResource(
    () => loadBookings(user, provider, id),
    [user.id, provider, id],
  );
  if (state.busy) return <T muted>Loading latest offer…</T>;
  if (!state.data?.[0]) return <T muted>Request unavailable</T>;
  return (
    <Booking
      b={state.data[0]}
      provider={provider}
      refresh={state.reload}
      inline
    />
  );
}

function Booking({ b, provider, refresh, inline, checkout }) {
  const nav = useNavigation(),
    { user } = useAuth(),
    { run, working } = useTask();
  const [reporting, setReporting] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [amount, setAmount] = useState(""),
    [note, setNote] = useState(""),
    [reason, setReason] = useState(""),
    [rating, setRating] = useState("5");
  const offers = [...b.quotes].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  const last = offers.at(-1),
    canOffer = last ? last.author_id !== user.id : provider;
  const act = (op, extra = {}) =>
    run(async () => {
      await action(op, { booking_id: b.id, quote_id: last?.id, ...extra });
      setNote("");
      setAmount("");
      refresh();
    }, "Booking updated");
  const pay = (verify) =>
    run(
      async () => {
        try {
          await payment(
            verify
              ? { action: "verify", reference: b.pending.reference }
              : { action: "start", booking_id: b.id, purpose: "booking" },
          );
        } finally {
          refresh();
        }
      },
      verify ? "Payment verified" : null,
    );
  const draft = b.fee_only && b.status === "awaiting_payment";
  const started = useRef(false);
  useEffect(() => {
    if (!checkout || !draft || provider || started.current) return;
    started.current = true;
    nav.setParams({ checkout: false });
    pay(false);
  }, [checkout, draft, provider, nav, pay]);
  const due =
    b.paid > 0 || !b.deposit
      ? b.amount - b.paid
      : Math.round(b.amount * b.deposit) / 100;
  return (
    <Panel>
      <BookingSummary b={b} provider={provider} />
      {!!b.travel_fee && (
        <T>
          Travel · {money(b.travel_fee)}{" "}
          {b.fee_only
            ? "payable directly to provider"
            : "added to the agreed price"}
        </T>
      )}
      {!inline &&
        b.mode === "Home visit" &&
        (b.status === "confirmed" ? (
          <Trip
            kind="visit"
            job={b.id}
            provider={provider}
            destination={b.visit_pin}
          />
        ) : (
          <Directions pin={b.visit_pin} />
        ))}
      {!!b.notes && (
        <View style={{ gap: 3 }}>
          <T muted bold style={card.small}>
            Job notes
          </T>
          <T>{b.notes}</T>
        </View>
      )}
      <BookingPhotos paths={b.photos} />
      {draft && (
        <T bold>
          Your request will be sent once Tagit verifies the booking fee.
        </T>
      )}
      {b.fee_only && (
        <>
          <T bold>
            Tagit booking fee · {money(b.amount)} ·{" "}
            {b.paid > 0 ? "Paid" : b.provider_cancelled ? "Refunded" : "Unpaid"}
          </T>
          <T muted>
            {provider
              ? "Collect the service price and travel directly after the job. Tagit keeps only the booking fee."
              : "Pay the provider separately after the job. The Tagit fee is not a deposit."}
          </T>
          {provider &&
            ["requested", "confirmed"].includes(b.status) &&
            b.paid > 0 && (
              <Btn
                secondary
                disabled={working}
                onPress={() =>
                  cancelConfirm
                    ? run(async () => {
                        try {
                          await payment({
                            action: "cancel_paid_visit",
                            booking_id: b.id,
                          });
                        } finally {
                          refresh();
                        }
                      }, "Refund requested")
                    : setCancelConfirm(true)
                }
              >
                {cancelConfirm
                  ? "Confirm cancellation and refund"
                  : "Cancel and refund booking fee"}
              </Btn>
            )}
          {b.refund && (
            <Btn
              disabled={working}
              onPress={() =>
                run(async () => {
                  const r = await payment({
                    action: "check_refund",
                    reference: b.refund.reference,
                  });
                  refresh();
                  if (r.status !== "refunded")
                    throw Error("Refund status · " + r.status);
                }, "Refund confirmed")
              }
            >
              Check refund status
            </Btn>
          )}
        </>
      )}
      {!b.fee_only && b.amount != null && (
        <T bold>
          {money(b.amount)} · {money(b.paid)} paid · {b.deposit}% deposit
        </T>
      )}
      {provider && !b.fee_only && b.amount != null && (
        <T muted>
          Commission {b.commission}% · Estimated payout{" "}
          {money(b.amount * (1 - b.commission / 100))}
        </T>
      )}
      {offers.map((o) => (
        <View key={o.id}>
          <T bold>
            {o.author_id === user.id
              ? "You"
              : provider
                ? "Customer"
                : "Provider"}{" "}
            offered {money(o.amount)}
          </T>
          {!!o.note && <T>{o.note}</T>}
        </View>
      ))}
      {b.status === "negotiating" && canOffer && (
        <>
          {last && (
            <Btn disabled={working} onPress={() => act("confirm")}>
              Accept {money(Number(last.amount) + Number(b.travel_fee || 0))} &
              confirm
            </Btn>
          )}
          <Field
            label="Your offer in GH₵"
            number
            value={amount}
            set={setAmount}
          />
          <Field label="What’s included" value={note} set={setNote} multi />
          <Btn
            disabled={working || !(Number(amount) > 0)}
            onPress={() => act("quote", { amount, note })}
          >
            {last ? "Counter offer" : "Send quote"}
          </Btn>
        </>
      )}
      {b.status === "negotiating" && !canOffer && (
        <T muted>Waiting for a reply</T>
      )}
      {provider && b.status === "requested" && (
        <Btn disabled={working} onPress={() => act("confirm")}>
          Confirm appointment
        </Btn>
      )}
      {!provider &&
        (draft || ["confirmed", "delivered"].includes(b.status)) &&
        due > 0 && (
          <Row>
            <Btn disabled={working} onPress={() => pay(false)}>
              {b.pending ? "Resume checkout" : "Pay"} · {money(due)}
            </Btn>
            {b.pending && (
              <Btn secondary disabled={working} onPress={() => pay(true)}>
                Verify payment
              </Btn>
            )}
          </Row>
        )}
      {provider && b.status === "confirmed" && (
        <Btn
          disabled={
            working ||
            Date.parse(b.starts_at) > Date.now() ||
            b.paid < Math.round(b.amount * b.deposit) / 100
          }
          onPress={() => act("deliver")}
        >
          Mark delivered
        </Btn>
      )}
      {!provider && b.status === "delivered" && b.paid === b.amount && (
        <Btn disabled={working} onPress={() => act("complete")}>
          Confirm completion
        </Btn>
      )}
      {!provider && b.status === "completed" && !b.review && (
        <>
          <T bold>Rate this service</T>
          <Choices
            values={["1", "2", "3", "4", "5"]}
            value={rating}
            set={setRating}
          />
          <Field label="Public review" multi value={note} set={setNote} />
          <Btn
            disabled={working}
            onPress={() => act("review", { rating, comment: note })}
          >
            Post review
          </Btn>
        </>
      )}
      <Row>
        {!inline && !!b.conversation_id && (
          <Btn
            secondary
            icon="chatbubble-outline"
            onPress={() =>
              provider
                ? nav.navigate("SellerChat", {
                    conversationId: b.conversation_id,
                    customer: {
                      id: b.customer_id,
                      name: b.customer?.full_name,
                    },
                    sellerId: b.seller_id,
                    seller: b.seller,
                  })
                : nav.navigate("Chat", { seller: b.seller })
            }
          >
            Chat
          </Btn>
        )}
        {["awaiting_payment", "requested", "negotiating", "confirmed"].includes(
          b.status,
        ) &&
          !b.paid &&
          !b.pending && (
            <Btn secondary disabled={working} onPress={() => act("cancel")}>
              {provider || last ? "Decline" : "Cancel"}
            </Btn>
          )}
      </Row>
      {!!b.dispute && <T>Dispute · {b.dispute}</T>}
      {!!b.resolution && <T>Resolution · {b.resolution}</T>}
      {["confirmed", "delivered", "completed"].includes(b.status) && (
        <>
          <Btn
            secondary
            icon="flag-outline"
            onPress={() => setReporting((v) => !v)}
          >
            {reporting ? "Close report" : "Report an issue"}
          </Btn>
          {reporting && (
            <>
              <Field
                label="What happened?"
                placeholder="Describe the issue or refund request"
                value={reason}
                set={setReason}
              />
              <Btn
                secondary
                disabled={working || reason.trim().length < 5}
                onPress={() => act("dispute", { reason })}
              >
                Open dispute
              </Btn>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
