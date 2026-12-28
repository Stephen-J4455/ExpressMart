import test from "node:test";
import assert from "node:assert/strict";
import {
  coordinates,
  distance,
  mixServices,
  homeServiceRows,
  priceLabel,
  rankServices,
  minutes,
  sessionLength,
  serviceStepError,
  clock,
} from "../src/services/marketplace/model.js";
const a = {
  title: "Haircut",
  category: "Beauty",
  seller_id: "1",
  area: { location: "Accra", modes: ["Home visit"], latitude: 5, longitude: 0 },
};
const b = {
  title: "Portraits",
  category: "Creative",
  seller_id: "2",
  area: { location: "Kumasi", modes: ["On site"] },
};
test("service discovery filters, personalization and distance", () => {
  assert.deepEqual(coordinates("5.0, 0"), [5, 0]);
  assert.equal(coordinates("91,9"), null);
  assert.equal(coordinates(",9"), null);
  assert.equal(distance(a.area, [5, 0]), 0);
  assert.equal(
    rankServices([a, b], {
      query: "portrait",
      mode: "On site",
      area: "kuma",
    })[0].title,
    "Portraits",
  );
  assert.equal(
    rankServices([a, b], { interests: ["Creative"] })[0].title,
    "Portraits",
  );
  assert.equal(rankServices([b, a], { following: ["1"] })[0].title, "Haircut");
  assert.equal(rankServices([a, b], { origin: [5, 0] }).length, 1);
});
test("mixed feed preserves product order and avoids duplicates", () => {
  const products = Array.from({ length: 500 }, (_, id) => ({ id }));
  const merged = mixServices(products, [a, b]);
  assert.equal(merged.length, 502);
  assert.deepEqual(
    merged.filter((p) => p.id != null),
    products,
  );
  assert.deepEqual(mixServices([], [a, b]), [a, b]);
  assert.equal(mixServices(products, []), products);
});
test("prices and Ghana working hours", () => {
  assert.equal(priceLabel({ pricing: "hourly", price: 30 }), "GH₵30.00 / hour");
  assert.equal(priceLabel({ pricing: "quote" }), "Request a quote");
  assert.equal(clock(minutes("09:45")), "09:45");
  assert.throws(() => minutes("11:62"));
});

test("service editor checks the current step before continuing", () => {
  const form = {
    title: "Haircut", description: "A trim", category: "Beauty",
    pricing: "fixed", price: "20.50", deposit: "0",
    location: "", modes: ["Online"], point: "", radius: 0,
    opens: "09:00", closes: "17:00", days: ["Mon"], duration: 60,
  };
  for (const step of ["Details", "Portfolio", "Pricing", "Location", "Availability"])
    assert.equal(serviceStepError(step, form), "");
  const invalid = (step, changes) =>
    assert.ok(serviceStepError(step, { ...form, ...changes }));
  invalid("Details", { category: "" });
  invalid("Pricing", { deposit: "101" });
  invalid("Pricing", { price: "0" });
  invalid("Pricing", { pricing: "packages", packages: [
    { label: "A", price: 5 }, { label: "A ", price: 10 },
  ] });
  assert.equal(serviceStepError("Pricing", { ...form, pricing: "quote", price: "" }), "");
  invalid("Location", { modes: ["Home visit"] });
  invalid("Location", { point: "91, -1" });
  invalid("Availability", { days: [] });
  invalid("Availability", { opens: "09:99" });
  invalid("Availability", { pricing: "hourly", closes: "09:45" });
  invalid("Availability", { pricing: "daily", closes: "22:00" });
  assert.equal(sessionLength({ ...form, pricing: "daily" }), 480);
});

test("Home cards show published services and respect following", () => {
  const active = { status: "active", seller: { name: "Studio" } };
  const services = [
    { ...a, ...active, id: "first" },
    { ...b, ...active, id: "second" },
    { ...a, ...active, id: "pending", status: "pending" },
    { ...a, ...active, id: "hidden", seller: null },
  ];
  const rows = homeServiceRows(services, ["2"]);
  assert.deepEqual(rows.map(x => x.id), ["service-second", "service-first"]);
  assert.equal(rows[0].__type, "service");
  assert.equal(rows[0].service.id, "second");
  assert.deepEqual(homeServiceRows(services, ["2"], true), rows.slice(0, 1));
  assert.deepEqual(homeServiceRows(services, [], true), []);
  const products = [{id: "first"}, {id:"x"}, {id:"y"}];
  assert.deepEqual(mixServices(products, rows)[3], rows[0]);
});
