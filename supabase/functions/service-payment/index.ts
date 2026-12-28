import {
  serviceRoute,
  serviceStatus,
  telcoAction,
  webhook as telcoWebhook,
} from "../_shared/telco.ts";
import { createClient } from "npm:@supabase/supabase-js@2.86.0";

const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers":
    "authorization,apikey,x-client-info,content-type",
  "access-control-allow-methods": "POST,OPTIONS",
};
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers });
const key = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const payments = () => db.from("express_service_payments");
async function provider(path: string, payload?: Record<string, unknown>) {
  const res = await fetch("https://api.paystack.co/" + path, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json();
  if (!res.ok || !json.status) {
    throw Error(
      "Paystack could not confirm this request. Check the reference before retrying.",
    );
  }
  return json.data;
}
async function signed(raw: string, signature: string) {
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
  const enc = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    secret,
    Uint8Array.from(signature.match(/../g)!, (x) => parseInt(x, 16)),
    enc.encode(raw),
  );
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST" || !key) {
    return reply({ error: "Payment unavailable" }, 503);
  }
  try {
    const raw = await req.text();
    if (req.headers.has("x-telcopay-signature")) {
      return reply(
        await telcoWebhook(db, raw, req.headers.get("x-telcopay-signature")!),
      );
    }
    const body = JSON.parse(raw);
    const webhook = req.headers.has("x-paystack-signature");
    let ref = String(body.reference || ""), action = body.action;
    let buyer = "", admin = false, providerRefund = false;
    if (webhook) {
      if (!await signed(raw, req.headers.get("x-paystack-signature") || "")) {
        return reply({ error: "Invalid signature" }, 401);
      }
      if (
        body.event !== "charge.success" ||
        !String(body.data?.reference).startsWith("svc-")
      ) return reply({ ignored: true });
      action = "verify";
      ref = body.data.reference;
    } else {
      const Authorization = req.headers.get("authorization") || "";
      const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization } },
        auth: { persistSession: false },
      });
      const { data: { user }, error } = await client.auth.getUser(
        Authorization.replace(/^Bearer /i, ""),
      );
      if (error || !user) return reply({ error: "Sign in required" }, 401);
      buyer = user.id;
      if (typeof action === "string" && action.startsWith("telco-")) {
        return reply(await telcoAction(db, user, body));
      }
      if (action === "start") {
        if (!user.email) {
          return reply({ error: "An email is required for checkout" }, 400);
        }
        const { data: p, error } = await client.rpc("service_action", {
          op: "checkout",
          p: {
            service_id: body.service_id,
            booking_id: body.booking_id,
            purpose: body.purpose,
          },
        });
        if (error) return reply({ error: error.message }, 400);
        const mobile = await serviceRoute(db, p, body.mobileCheckout === true);
        if (mobile) return reply(mobile);
        if (p.checkout_url) {
          return reply({ url: p.checkout_url, reference: p.reference });
        }
        const payload: Record<string, unknown> = {
          email: user.email,
          amount: Math.round(p.amount * 100),
          currency: "GHS",
          metadata: { service_reference: p.reference, service_payer: p.payer },
          reference: p.reference,
        };
        // Fee-only bookings have no provider split. The RPC owns both amounts.
        if (p.purpose === "booking" && !p.subaccount && p.fee !== p.amount) {
          throw Error("Missing provider payout account");
        }
        if (p.purpose === "booking" && p.subaccount) {
          Object.assign(payload, {
            subaccount: p.subaccount,
            transaction_charge: Math.round(p.fee * 100),
            bearer: "account",
          });
        }
        const data = await provider("transaction/initialize", payload);
        if (
          data.reference !== p.reference ||
          !data.authorization_url?.startsWith("https://")
        ) throw Error("Unexpected checkout response");
        await payments().update({ checkout_url: data.authorization_url }).eq(
          "reference",
          p.reference,
        ).eq("status", "pending").throwOnError();
        return reply({ url: data.authorization_url, reference: p.reference });
      }
      if (action === "cancel_paid_visit") {
        const { data: booking, error } = await client.rpc("service_action", {
          op: action,
          p: { booking_id: body.booking_id },
        });
        if (error) return reply({ error: error.message }, 400);
        const { data: charge } = await payments().select("reference")
          .eq("booking_id", booking.id).eq("purpose", "booking").eq(
            "status",
            "paid",
          ).single();
        if (!charge) {
          throw Error("Cancellation recorded. Contact support for the refund.");
        }
        ref = charge.reference;
        providerRefund = true;
        action = "refund";
      }
      const { data: profile } = await db.from("express_profiles").select(
        "role,is_active",
      ).eq("id", buyer).single();
      admin = profile?.is_active && profile?.role === "admin";
    }
    const { data: p } = await payments().select("*").eq("reference", ref)
      .maybeSingle();
    if (!p || (!webhook && p.payer !== buyer && !admin && !providerRefund)) {
      return reply({ error: "Payment unavailable" }, 403);
    }
    if (p.gateway === "telcopay") {
      if (action === "verify") return reply(await serviceStatus(db, ref));
      if (providerRefund) return reply({ status: "manual_refund" });
      throw Error("Record external refund in Payment gateways");
    }
    async function settle(event: string) {
      await db.rpc("service_settle", { ref, event }).throwOnError();
      return reply({ status: event });
    }
    if (action === "verify") {
      if (p.status === "paid") return reply({ status: "paid" });
      if (p.status !== "pending") {
        return reply({ error: "Payment is " + p.status }, 409);
      }
      const tx = await provider(
        "transaction/verify/" + encodeURIComponent(ref),
      );
      if (
        tx.reference !== ref || tx.currency !== "GHS" ||
        tx.metadata?.service_reference !== ref ||
        tx.metadata?.service_payer !== p.payer ||
        tx.amount !== Math.round(p.amount * 100)
      ) throw Error("Verification mismatch");
      if (tx.status !== "success") {
        if (tx.status === "failed") {
          await payments().update({ status: "failed" }).eq("reference", ref).eq(
            "status",
            "pending",
          ).throwOnError();
        }
        return reply({ error: "Payment is " + tx.status }, 409);
      }
      return await settle("paid");
    }
    if (
      (!admin && !providerRefund && action !== "check_refund") || !p.booking_id
    ) {
      return reply({ error: "Admin access required" }, 403);
    }
    if (action === "refund" && p.status === "paid") {
      // Lock the dispute and reserve this charge before calling Paystack. Never
      // automatically retry an ambiguous refund request.
      await db.rpc("service_reserve_refund", { ref }).throwOnError();
      const refund = await provider("refund", {
        transaction: ref,
        amount: Math.round(p.amount * 100),
        currency: "GHS",
      });
      if (!refund.id) throw Error("Refund needs reconciliation");
      await payments().update({ refund_id: String(refund.id) }).eq(
        "reference",
        ref,
      ).throwOnError();
      return reply({ status: "refund_pending" });
    }
    if (
      action === "check_refund" && p.status === "refund_pending" && p.refund_id
    ) {
      const refund = await provider(
        "refund/" + encodeURIComponent(p.refund_id),
      );
      if (
        String(refund.id) !== p.refund_id ||
        Number(refund.amount) !== Math.round(p.amount * 100) ||
        refund.currency !== "GHS"
      ) throw Error("Refund mismatch");
      if (refund.status === "processed") return await settle("refunded");
      if (refund.status === "failed") {
        await payments().update({ status: "paid", refund_id: null }).eq(
          "reference",
          ref,
        ).eq("status", "refund_pending").throwOnError();
      }
      return reply({ status: refund.status });
    }
    return reply(
      { error: "Check the payment in Paystack before proceeding" },
      409,
    );
  } catch (e) {
    return reply({
      error: e instanceof Error ? e.message : "Payment needs reconciliation",
    }, 400);
  }
});
