import {
  allocate,
  signedTelco,
  telcoAction,
  verifiedStatus,
  webhook,
} from "./telco.ts";
function assert(ok: unknown) {
  if (!ok) throw Error("assertion failed");
}
Deno.test("allocations include shipping and deduct seller fees", () => {
  const r = allocate({
    a: { subtotal: 200, serviceFee: 10, shippingFee: 20 },
    b: { subtotal: 100, serviceFee: 5, shippingFee: 0 },
  });
  assert(r.a === 210 && r.b === 95);
  for (const subtotal of [-1, 10001, NaN]) {
    let denied = false;
    try {
      allocate({ s: { subtotal, serviceFee: 0, shippingFee: 0 } });
    } catch {
      denied = true;
    }
    assert(denied);
  }
});
Deno.test("verify amount, currency, operation and reference before settlement", () => {
  const tx = {
    amount: 40,
    currency: "GHS",
    reference: "COL-1",
    status: "successful",
    type: "collection",
  };
  const r = { provider_ref: "COL-1", amount: 40 };
  assert(verifiedStatus(tx, r) === "paid");
  assert(verifiedStatus({ ...tx, status: "reversed" }, r) === "review");
  for (
    const change of [{ amount: 39 }, { reference: "COL-2" }, {
      currency: "USD",
    }, { type: "disbursement" }]
  ) {
    let denied = false;
    try {
      verifiedStatus({ ...tx, ...change }, r);
    } catch {
      denied = true;
    }
    assert(denied);
  }
});
Deno.test("signed webhook verifies collection against status API, rejects stale and tampered data", async () => {
  const secret = "local-only",
    enc = new TextEncoder(),
    t = Math.floor(Date.now() / 1000);
  const raw = JSON.stringify({
    event: "collection.successful",
    data: { reference: "COL-1" },
  });
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = Array.from(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", k, enc.encode(t + "." + raw)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  const header = "t=" + t + ",v1=" + sig;
  assert(await signedTelco(raw, header, secret));
  assert(!await signedTelco(raw + " ", header, secret));
  assert(!await signedTelco(raw, header, secret, (t + 301) * 1000));
  const old = globalThis.fetch;
  const oldKey = Deno.env.get("TELCOPAY_API_KEY");
  Deno.env.set("TELCOPAY_API_KEY", "tpk_live_fixture");
  const env = Deno.env.get("TELCOPAY_WEBHOOK_SECRET");
  Deno.env.set("TELCOPAY_WEBHOOK_SECRET", secret);
  let settled = false;
  const db = {
    from: () => db,
    select: () => db,
    eq: () => db,
    maybeSingle: () => db,
    throwOnError: () => ({
      data: { provider_ref: "COL-1", id: "one", amount: 50 },
    }),
    rpc: (name: string, args: any) => {
      settled = name === "finish_telco_charge" && args.charge === "one" &&
        args.result === "paid";
      return db;
    },
  };
  try {
    globalThis.fetch = (url) => {
      assert(String(url).endsWith("status&reference=COL-1"));
      return Promise.resolve(
        Response.json({
          success: true,
          data: {
            type: "collection",
            status: "successful",
            amount: 50,
            currency: "GHS",
            reference: "COL-1",
          },
        }),
      );
    };
    await webhook(db, raw, header);
    assert(settled);
  } finally {
    globalThis.fetch = old;
    if (oldKey === undefined) Deno.env.delete("TELCOPAY_API_KEY");
    else Deno.env.set("TELCOPAY_API_KEY", oldKey);
    if (env === undefined) Deno.env.delete("TELCOPAY_WEBHOOK_SECRET");
    else Deno.env.set("TELCOPAY_WEBHOOK_SECRET", env);
  }
});
Deno.test("release uses the reserved amount, verified seller destination and stable payout key", async () => {
  const before = globalThis.fetch;
  const config = {
    TELCOPAY_API_KEY: "tpk_live_fixture",
    TELCOPAY_WEBHOOK_SECRET: "mock",
    TELCOPAY_MARKETPLACE_ENABLED: "true",
  };
  const old = Object.keys(config).map((k) => [k, Deno.env.get(k)]);
  for (const [k, v] of Object.entries(config)) Deno.env.set(k, v);
  let target = "", reserved = false, sent = 0;
  const db = {
    from: (s: string) => {
      target = s;
      return db;
    },
    select: () => db,
    eq: () => db,
    single: () => db,
    update: () => db,
    rpc: (op: string) => {
      assert(op === "reserve_telco_share");
      target = "reserve";
      reserved = true;
      return db;
    },
    throwOnError: () => ({
      data: target === "reserve"
        ? { id: "one-share", amount: 95 }
        : target === "express_sellers"
        ? {
          account_verified: true,
          payment_provider: "mobile_money",
          account_code: "0244000000",
        }
        : { seller_id: "seller" },
    }),
  };
  try {
    globalThis.fetch = (url, o) => {
      const payload = JSON.parse(String(o?.body));
      if (String(url).endsWith("account-name")) {
        assert(payload.account_number === "0244000000");
        return Promise.resolve(
          Response.json({
            success: true,
            data: { account_name: "Test Recipient" },
          }),
        );
      }
      assert(String(url).endsWith("disbursements") && reserved);
      assert(
        new Headers(o?.headers).get("Idempotency-Key") === "out-one-share",
      );
      assert(
        payload.amount === 95 && payload.recipient_msisdn === "0244000000",
      );
      sent++;
      return Promise.resolve(
        Response.json({ success: true, data: { reference: "DIS-1" } }),
      );
    };
    await telcoAction(db, { id: "admin" }, {
      action: "telco-admin-release",
      network: "mtn",
      id: "one-share",
      name: "Test Recipient",
      ending: "0000",
      amount: 999,
      phone: "0200000000",
    });
    assert(sent === 1);
  } finally {
    globalThis.fetch = before;
    for (const [k, v] of old) {
      if (v === undefined) Deno.env.delete(k!);
      else Deno.env.set(k!, v);
    }
  }
});
