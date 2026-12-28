import { Directions } from "../../maps/Location";
import { Trip } from "../../maps/Trip";
import { useState } from "react";
import { FlatList, View } from "react-native";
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
  openAttachment,
} from "./api";
import { money, timeText, dayText } from "./model";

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
  return (
    <Page
      title={provider ? "Provider requests" : "My bookings"}
      state={state}
      list
    >
      <FlatList
        data={state.data || []}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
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
        }
        ListEmptyComponent={
          !state.busy ? <T muted>No bookings here yet.</T> : null
        }
        renderItem={({ item }) => (
          <Booking b={item} provider={provider} refresh={state.reload} />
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

function Booking({ b, provider, refresh, inline }) {
  const nav = useNavigation(),
    { user } = useAuth(),
    { run, working } = useTask();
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
        await payment(
          verify
            ? { action: "verify", reference: b.pending.reference }
            : { action: "start", booking_id: b.id, purpose: "booking" },
        );
        refresh();
      },
      verify ? "Payment verified" : null,
    );
  const due =
    b.paid > 0 || !b.deposit
      ? b.amount - b.paid
      : Math.round(b.amount * b.deposit) / 100;
  return (
    <Panel>
      <T muted>
        {b.status.toUpperCase()} · {b.mode}
      </T>
      <T big>{b.title}</T>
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
      <T bold>
        {dayText(b.starts_at)} · {timeText(b.starts_at)}–{timeText(b.ends_at)}{" "}
        GMT
      </T>
      <T>
        {provider ? b.customer?.full_name || "Customer" : b.seller?.name}
        {b.package ? " · " + b.package : ""}
      </T>
      {!!b.notes && <T>{b.notes}</T>}
      {!!b.photos.length && (
        <Row>
          {b.photos.map((path, i) => (
            <Btn
              secondary
              key={path}
              onPress={() => run(() => openAttachment(path))}
            >
              Photo {i + 1}
            </Btn>
          ))}
        </Row>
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
          {provider && b.status === "confirmed" && b.paid > 0 && (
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
        ["confirmed", "delivered"].includes(b.status) &&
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
        {!inline && (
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
        {["requested", "negotiating", "confirmed"].includes(b.status) &&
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
          <Field
            label="Report an issue"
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
    </Panel>
  );
}
