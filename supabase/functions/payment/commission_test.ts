import { commission, loadRules, ruleFrom } from "./commission.ts";
import { strict as assert } from "node:assert";

const rule = { rate: 5, threshold: 1000, flat: 30 };
const line = (price: number, quantity = 1) => ({ price, quantity });

Deno.test("threshold is exclusive and applies per unit, never to shipping or line total", () => {
  assert.equal(commission([line(1000)], rule).serviceFee, 50);
  assert.equal(commission([line(1000.01)], rule).serviceFee, 30);
  assert.equal(commission([line(600, 2)], rule).serviceFee, 60);
  assert.equal(
    commission([{ ...line(400), product: { price: 1200 } }], rule).serviceFee,
    20,
  );
});

Deno.test("mixed cart rounds percent once, charges flat per unit", () => {
  const quote = commission([line(1500, 2), line(100), line(0.05, 2)], rule);
  assert.equal(quote.serviceFee, 65.01);
  assert.equal(quote.flatFee, 60);
  assert.equal(quote.flatUnits, 2);
});

Deno.test("legacy default percentage is not interpreted as a flat amount", () => {
  const old = ruleFrom({
    service_fee_percentage: "5",
    default_commission_rate: 10,
  });
  assert.equal(commission([line(1500)], old).serviceFee, 75);
  assert.throws(() =>
    ruleFrom({ commission_threshold: 5, default_commission_amount: 20 })
  );
  assert.throws(() => ruleFrom({ service_fee_percentage: 101 }));
});

Deno.test("store overrides are independent and preserve explicit zero", async () => {
  const client = {
    from: (name: string) => ({
      select: () => ({
        in: () => ({
          data: name === "express_settings"
            ? [{ key: "service_fee_percentage", value: "5" }, {
              key: "commission_threshold",
              value: "1000",
            }, { key: "default_commission_amount", value: "30" }]
            : [{
              seller_id: "B",
              service_fee_percentage: 0,
              commission_threshold: 500,
              default_commission_amount: 15,
            }],
        }),
      }),
    }),
  };
  const rules = await loadRules(client, ["A", "B"]);
  assert.equal(commission([line(800)], rules.get("A")!).serviceFee, 40);
  assert.equal(commission([line(800)], rules.get("B")!).serviceFee, 15);
  assert.equal(commission([line(100)], rules.get("B")!).serviceFee, 0);
});
