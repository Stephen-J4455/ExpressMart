/// <reference lib="deno.ns" />
// Both Edge Functions use the same server-only ledger. Never accept allocations from the client.
type Db = any;
const charges = (db: Db) => db.from("express_telco_charges");
const shares = (db: Db) => db.from("express_telco_shares");
const key = () => Deno.env.get("TELCOPAY_API_KEY");
function configured() {
  const prod = Deno.env.get("SUPABASE_URL")?.includes("meiljgoztnhnyvtfkzuh.");
  return !!key() && !!Deno.env.get("TELCOPAY_WEBHOOK_SECRET") &&
    (!prod || key()!.startsWith("tpk_live_"));
}
function available(split = false) {
  if (!configured()) {
    throw Error("TelcoPay is not configured");
  }
  if (split && Deno.env.get("TELCOPAY_MARKETPLACE_ENABLED") !== "true") {
    throw Error("TelcoPay marketplace settlement is disabled");
  }
}
async function api(route: string, payload?: object, id?: string) {
  if (!configured()) throw Error("TelcoPay is not configured");
  const response = await fetch(
    "https://telco-pay.com/api/v1/index.php?route=" + route,
    {
      method: payload ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key(),
        "Content-Type": "application/json",
        ...(id ? { "Idempotency-Key": id } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    },
  );
  const json = await response.json();
  if (!response.ok || json.success !== true || !json.data) {
    throw Error(
      "TelcoPay could not confirm the request. Check status before retrying.",
    );
  }
  return json.data;
}
export async function signedTelco(
  raw: string,
  header: string,
  secret: string,
  now = Date.now(),
) {
  const { t, v1 } = Object.fromEntries(
    header.split(",").map((x) => x.trim().split("=")),
  );
  if (
    !secret || !/^\d{10}$/.test(t) || !/^\w{64}$/.test(v1) ||
    !/^[a-f0-9]+$/i.test(v1) || Math.abs(now / 1000 - Number(t)) > 300
  ) return false;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    k,
    Uint8Array.from(v1.match(/../g)!, (x) => parseInt(String(x), 16)),
    enc.encode(t + "." + raw),
  );
}
export function verifiedStatus(tx: any, row: any, payout = false) {
  if (
    !row.provider_ref || tx.reference !== row.provider_ref ||
    tx.currency !== "GHS" || Number(tx.amount) !== Number(row.amount) ||
    tx.type !== (payout ? "disbursement" : "collection")
  ) throw Error("TelcoPay transaction mismatch");
  if (tx.status === "successful") return "paid";
  if (tx.status === "failed") return "failed";
  if (tx.status === "reversed") return "review";
  return "pending";
}
async function reconcile(db: Db, row: any, payout = false) {
  if (!row.provider_ref) {
    throw Error("Reference not available. Contact support with " + row.id);
  }
  const tx = await api(
    "status&reference=" + encodeURIComponent(row.provider_ref),
  );
  const status = verifiedStatus(tx, row, payout);
  if (status === "pending") return { status };
  if (payout) {
    await shares(db).update({ status }).eq("id", row.id).in(
      "status",
      status === "review" ? ["paid", "sending"] : ["sending"],
    ).throwOnError();
  } else {
    await db.rpc("finish_telco_charge", {
      charge: row.id,
      result: status,
    }).throwOnError();
  }
  return { status };
}
export async function webhook(db: Db, raw: string, header: string) {
  if (
    !await signedTelco(
      raw,
      header,
      Deno.env.get("TELCOPAY_WEBHOOK_SECRET") || "",
    )
  ) throw Error("Invalid signature");
  const { event, data } = JSON.parse(raw);
  if (
    !/^(collection|disbursement)\.(successful|failed|reversed)$/.test(event) ||
    !data?.reference
  ) return { ignored: true };
  const payout = event.startsWith("disbursement");
  const { data: row } = await (payout ? shares(db) : charges(db)).select("*")
    .eq("provider_ref", data.reference).maybeSingle().throwOnError();
  if (!row) return { ignored: true };
  return reconcile(db, row, payout);
}
export async function enabled(db: Db, purpose: string) {
  const { data } = await db.from("express_gateway_routes").select("telcopay")
    .eq("purpose", purpose).single().throwOnError();
  return data.telcopay;
}
const summary = (row: any) => ({
  gateway: "telcopay",
  id: row.id,
  amount: row.amount,
  status: row.status,
  started: !!row.provider_ref,
  reference: "tc-" + row.id,
});
async function create(db: Db, row: any) {
  available(["order", "service"].includes(row.purpose));
  if (
    !(row.amount > 0) ||
    Math.abs(row.amount * 100 - Math.round(row.amount * 100)) > 0.00001
  ) throw Error("Invalid amount");
  const { data } = await charges(db).insert(row).select("*").single()
    .throwOnError();
  return summary(data);
}
async function eligible(db: Db, ids: string[]) {
  const { data: sellers } = await db.from("express_sellers").select(
    "id,account_code,payment_provider,account_verified",
  ).in("id", ids).eq("is_active", true).throwOnError();
  if (
    !ids.length || sellers.length !== ids.length ||
    sellers.some((s: any) =>
      !s.account_verified || !s.account_code ||
      !["mobile_money", "bank"].includes(s.payment_provider)
    )
  ) return false;
  return true;
}
export function allocate(groups: Record<string, any>) {
  const result: Record<string, number> = {};
  for (const [id, g] of Object.entries(groups)) {
    const n = Math.round((g.subtotal + g.shippingFee - g.serviceFee) * 100) /
      100;
    if (!Number.isFinite(n) || n < 0 || n > 10000) {
      throw Error("Seller allocation outside TelcoPay limits. Use Paystack.");
    }
    result[id] = n;
  }
  return result;
}
export const cartKey = (items: any[]) =>
  JSON.stringify(
    items.map(
      (i) => [
        i.id,
        i.product_id,
        i.quantity,
        Number(i.price ?? i.product?.price),
      ],
    ).sort(),
  );
export async function productCharge(
  db: Db,
  payer: string,
  amount: number,
  metadata: any,
  items: any[],
  useTelco: boolean,
) {
  const { data } = await charges(db).select("*").eq("payer", payer).eq(
    "purpose",
    "order",
  ).eq("fulfilled", false).neq("status", "failed").maybeSingle().throwOnError();
  const cart = cartKey(items);
  if (data && !data.request_data && data.status === "pending") {
    await db.rpc("dismiss_telco_charge", { charge: data.id, owner: payer })
      .throwOnError();
  } else if (data) {
    if (
      data.snapshot.cart !== cart || data.amount !== amount ||
      JSON.stringify(data.snapshot.delivery) !==
        JSON.stringify(metadata.delivery)
    ) {
      throw Error(
        "Unresolved Mobile Money checkout. Contact support with " + data.id,
      );
    }
    return summary(data);
  }
  if (!useTelco || !await enabled(db, "order")) return null;
  if (
    items.some((i) =>
      Number(i.price ?? i.product.price) !== Number(i.product.price)
    ) || metadata.discount_amount || metadata.coupon_code
  ) return null;
  if (!await eligible(db, Object.keys(metadata.breakdown))) return null;
  if (
    Object.values(metadata.breakdown).some((g: any) =>
      Math.round((g.subtotal + g.shippingFee - g.serviceFee) * 100) > 1000000
    )
  ) return null;
  return create(db, {
    payer,
    purpose: "order",
    amount,
    snapshot: {
      ...metadata,
      cart,
      items: items.map((i) => ({
        id: i.id,
        product_id: i.product_id,
        seller_id: i.product.seller_id,
        title: i.product.title,
        thumbnail: i.product.thumbnail || i.product.thumbnails?.[0],
        price: i.product.price,
        quantity: i.quantity,
        size: i.size,
        color: i.color,
        shipping_fee: i.product.shipping_fee || 0,
      })),
      shares: allocate(metadata.breakdown),
    },
  });
}
export async function orderReceipt(db: Db, id: string, payer: string) {
  const { data: r } = await charges(db).select("*").eq("id", id).eq(
    "payer",
    payer,
  ).eq("purpose", "order").eq("status", "paid").single().throwOnError();
  return {
    status: "success",
    reference: "tc-" + id,
    amount: Math.round(r.amount * 100),
    currency: "GHS",
    channel: "mobile_money",
    metadata: r.snapshot,
    provider_reference: r.provider_ref,
  };
}
export async function serviceRoute(db: Db, p: any, supported: boolean) {
  const purpose = p.subaccount ? "service" : p.purpose;
  if (!p.gateway) {
    let gateway = supported && await enabled(db, purpose)
      ? "telcopay"
      : "paystack";
    if (gateway === "telcopay" && purpose === "service") {
      const { data: s } = await db.from("express_services").select("seller_id")
        .eq("id", p.service_id).single().throwOnError();
      if (p.amount - p.fee > 10000 || !await eligible(db, [s.seller_id])) {
        gateway = "paystack";
      }
    }
    if (gateway === "telcopay") available(purpose === "service");
    const { data } = await db.from("express_service_payments").update({
      gateway,
    }).eq("reference", p.reference).is("gateway", null).eq("status", "pending")
      .select("gateway").single().throwOnError();
    p.gateway = data.gateway;
  }
  if (p.gateway !== "telcopay") return null;
  if (!supported) throw Error("Resume this payment with the latest app");
  const { data } = await charges(db).select("*").eq("service_ref", p.reference)
    .maybeSingle().throwOnError();
  if (data) return summary(data);
  let snapshot = null;
  if (purpose === "service") {
    const { data: s } = await db.from("express_services").select("seller_id")
      .eq("id", p.service_id).single().throwOnError();
    snapshot = {
      shares: allocate({
        [s.seller_id]: {
          subtotal: p.amount,
          shippingFee: 0,
          serviceFee: p.fee,
        },
      }),
    };
  }
  return create(db, {
    payer: p.payer,
    purpose,
    amount: p.amount,
    service_ref: p.reference,
    snapshot,
  });
}
export async function serviceStatus(db: Db, ref: string) {
  const { data } = await charges(db).select("*").eq("service_ref", ref).single()
    .throwOnError();
  if (data.status !== "paid" && (await reconcile(db, data)).status !== "paid") {
    throw Error("Payment not confirmed");
  }
  return { status: "paid" };
}
function number(phone: string, network: string) {
  if (!/^0\d{9}$/.test(phone) || !["mtn", "at", "telecel"].includes(network)) {
    throw Error("Choose a network and enter a ten-digit Ghana number");
  }
  return phone;
}
export async function telcoAction(db: Db, user: any, b: any) {
  const payer = user.id;
  if (b.action === "telco-direct") {
    const purpose = b.purpose;
    if (!["store_registration", "enterprise_upgrade"].includes(purpose)) {
      throw Error("Unsupported fee");
    }
    const { data } = await charges(db).select("*").eq("purpose", purpose).eq(
      "payer",
      payer,
    ).neq("status", "failed").maybeSingle().throwOnError();
    if (data && !data.request_data && data.status === "pending") {
      await db.rpc("dismiss_telco_charge", { charge: data.id, owner: payer })
        .throwOnError();
    } else if (data) return summary(data);
    if (!await enabled(db, purpose)) return { gateway: "paystack" };
    const { data: fee } = await db.from("express_settings").select("value").eq(
      "key",
      purpose + "_fee",
    ).single().throwOnError();
    const { data: s } = await db.from("express_sellers").select(
      "id,enterprise_enabled",
    ).eq("user_id", payer).maybeSingle().throwOnError();
    if (purpose === "enterprise_upgrade" ? (!s || s.enterprise_enabled) : !!s) {
      throw Error("Account no longer eligible");
    }
    return create(db, {
      payer,
      purpose,
      amount: Number(fee.value),
      seller_id: s?.id,
    });
  }
  const admin = b.action.startsWith("telco-admin");
  if (admin) {
    await db.from("express_profiles").select("id").eq("id", payer).eq(
      "role",
      "admin",
    ).eq("is_active", true).single().throwOnError();
    if (b.action === "telco-admin-refund") {
      await db.rpc("record_telco_refund", {
        charge: b.id,
        receipt: b.receipt,
        actor: payer,
      }).throwOnError();
      return { status: "refunded" };
    }
    if (b.action === "telco-admin-check") {
      const { data } = await (b.payout ? shares(db) : charges(db)).select("*")
        .eq("id", b.id).single().throwOnError();
      return reconcile(db, data, !!b.payout);
    }
    if (b.action === "telco-admin-balance") {
      const balance = await api("account-balance");
      const available = balance.available_balance ?? balance.available;
      if (available == null || !Number.isFinite(Number(available))) {
        throw Error("Check the merchant balance in TelcoPay");
      }
      return { available: Number(available) };
    }
    if (b.action === "telco-admin-ready") {
      return {
        configured: configured(),
        marketplace: Deno.env.get("TELCOPAY_MARKETPLACE_ENABLED") === "true",
        test: key()?.startsWith("tpk_test_"),
      };
    }
    available(true);
    const bank = b.network === "bank";
    const { data: share } = await shares(db).select("seller_id").eq("id", b.id)
      .eq("status", "held").single().throwOnError();
    const { data: seller } = await db.from("express_sellers").select(
      "account_code,payment_provider,account_verified",
    ).eq("id", share.seller_id).eq("is_active", true).single().throwOnError();
    if (
      !seller.account_verified || !seller.account_code ||
      seller.payment_provider !== (bank ? "bank" : "mobile_money")
    ) throw Error("Check the seller’s verified payout method.");
    const account = bank
      ? String(seller.account_code)
      : number(String(seller.account_code).replace(/^\+?233/, "0"), b.network);
    if (bank && (!/^\d{6,20}$/.test(account) || !/^\d{2,10}$/.test(b.code))) {
      throw Error("Check the bank and account numbers");
    }
    const lookup = await api("account-name", {
      type: bank ? "bank" : "momo",
      ...(bank ? { bank_code: b.code } : { network: b.network }),
      account_number: account,
    });
    const name = lookup.account_name || lookup.name;
    if (!name) throw Error("Account holder unavailable");
    if (b.action === "telco-admin-lookup") {
      return { name, ending: account.slice(-4) };
    }
    if (
      b.action !== "telco-admin-release" || b.name !== name ||
      b.ending !== account.slice(-4)
    ) {
      throw Error("Verify the recipient again");
    }
    const recipient = {
      recipient_name: name,
      ...(bank
        ? {
          channel: "bank_transfer",
          recipient_bank_code: b.code,
          recipient_account_number: account,
        }
        : {
          channel: "mobile_money",
          network: b.network,
          recipient_msisdn: account,
        }),
    };
    const { data: r } = await db.rpc("reserve_telco_share", {
      share: b.id,
      recipient,
      actor: payer,
    }).single().throwOnError();
    const tx = await api("disbursements", {
      ...recipient,
      amount: r.amount,
      narration: "Tagit " + r.id,
    }, "out-" + r.id);
    if (!tx.reference) throw Error("Check payout in TelcoPay");
    await shares(db).update({ provider_ref: tx.reference }).eq("id", r.id).eq(
      "status",
      "sending",
    ).throwOnError();
    return { status: "sending" };
  }
  const { data: r } = await charges(db).select("*").eq("id", b.id).eq(
    "payer",
    payer,
  ).single().throwOnError();
  if (r.status !== "pending") return summary(r);
  if (b.action === "telco-dismiss" && !r.request_data) {
    await db.rpc("dismiss_telco_charge", { charge: r.id, owner: payer })
      .throwOnError();
    return { status: "cancelled" };
  }
  if (b.action === "telco-dismiss") return { status: r.status };
  if (r.provider_ref) return reconcile(db, r);
  if (b.action !== "telco-collect") throw Error("Resume Mobile Money checkout");
  available(["order", "service"].includes(r.purpose));
  if (!await enabled(db, r.purpose)) {
    throw Error("This gateway is disabled. Contact support.");
  }
  const payload = {
    amount: r.amount,
    network: b.network,
    customer_msisdn: number(b.phone, b.network),
    customer_name: String(b.name || "").trim().slice(0, 80),
    narration: "Tagit " + r.id,
  };
  if (!payload.customer_name) throw Error("Enter account name");
  if (!r.request_data) {
    await charges(db).update({ request_data: payload }).eq("id", r.id).is(
      "request_data",
      null,
    ).eq("status", "pending").select("id").single().throwOnError();
  } else if (
    Object.keys(payload).some((k) =>
      r.request_data[k] !== payload[k as keyof typeof payload]
    )
  ) throw Error("Resume with the same payment details");
  const tx = await api("collections", payload, "in-" + r.id);
  if (!tx.reference) throw Error("Missing collection reference");
  await charges(db).update({ provider_ref: tx.reference }).eq("id", r.id).is(
    "provider_ref",
    null,
  ).select("id").single().throwOnError();
  return { status: "pending" };
}
