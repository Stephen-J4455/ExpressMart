type Rule = { rate: number; threshold: number; flat: number };
type Item = {
  price?: number;
  quantity: number;
  product?: { price?: number; seller_id?: string };
};

export function ruleFrom(row: Record<string, unknown>): Rule {
  const rate = Number(row.service_fee_percentage ?? 0);
  const threshold = Number(row.commission_threshold ?? 0);
  const flat = Number(row.default_commission_amount ?? 0);
  if (
    ![rate, threshold, flat].every(Number.isFinite) || rate < 0 || rate > 100 ||
    threshold < 0 || flat < 0 || flat > threshold ||
    (threshold > 0) !== (flat > 0)
  ) {
    throw new Error("Invalid product commission settings");
  }
  return { rate, threshold, flat };
}

export async function loadRules(client: any, ids: string[]) {
  const [settings, stores] = await Promise.all([
    client.from("express_settings").select("key,value")
      .in("key", [
        "service_fee_percentage",
        "commission_threshold",
        "default_commission_amount",
      ]),
    client.from("express_store_commissions").select("*").in("seller_id", ids),
  ]);
  if (settings.error || stores.error) {
    throw new Error("Could not load product commissions");
  }
  const defaults = ruleFrom(
    Object.fromEntries(settings.data.map((r: any) => [r.key, r.value])),
  );
  const rules = new Map(ids.map((id) => [id, defaults]));
  for (const row of stores.data) rules.set(row.seller_id, ruleFrom(row));
  return rules;
}

// Round the percentage once per seller, excluding units charged a flat fee.
export function commission(items: Item[], rule: Rule) {
  let percentageBase = 0, flatUnits = 0;
  for (const item of items) {
    const unit = Math.round(Number(item.price ?? item.product?.price) * 100);
    const quantity = Number(item.quantity);
    if (
      !Number.isSafeInteger(unit) || unit < 0 ||
      !Number.isSafeInteger(quantity) || quantity < 1
    ) {
      throw new Error("Invalid cart item");
    }
    if (rule.threshold > 0 && unit > Math.round(rule.threshold * 100)) {
      flatUnits += quantity;
    } else percentageBase += unit * quantity;
  }
  const flat = flatUnits * Math.round(rule.flat * 100);
  const percent = Math.round(percentageBase * rule.rate / 100);
  return {
    serviceFee: (flat + percent) / 100,
    flatFee: flat / 100,
    flatUnits,
    rule,
  };
}
