export function point(p: any) {
  if (
    !Number.isFinite(p?.latitude) || Math.abs(p.latitude) > 90 ||
    !Number.isFinite(p?.longitude) || Math.abs(p.longitude) > 180
  ) throw Error("Confirm a map pin first");
  return { latitude: p.latitude, longitude: p.longitude };
}
export function price(
  store: any,
  route: any,
  visit: boolean,
  subtotal: number,
  pickup: boolean,
) {
  const rate = Number(visit ? store.visit_per_km : store.delivery_per_km);
  const meters = Number(route?.distanceMeters);
  if (!Number.isSafeInteger(meters) || meters < 0) {
    throw Error("No driving route found");
  }
  if (!pickup && store.radius_km && meters > store.radius_km * 1000) {
    throw Error("Outside the delivery or visit radius");
  }
  if (pickup && !store.pickup) throw Error("Pickup unavailable");
  const free = !visit && store.free_over > 0 &&
    subtotal >= Number(store.free_over);
  const fee = pickup || free ? 0 : Math.round(
    (visit ? 0 : Number(store.base_fee)) * 100 +
      Math.round(rate * 100) * meters / 1000,
  );
  return {
    meters,
    minutes: Math.ceil(parseFloat(route.duration || "0") / 60),
    fee: fee / 100,
    rate,
    origin: [store.latitude, store.longitude],
    pickup,
    settings: [store.base_fee, store.free_over, store.radius_km, store.pickup],
    free,
  };
}
