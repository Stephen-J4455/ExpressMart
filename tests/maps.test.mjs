import test from "node:test";
import assert from "node:assert/strict";
import { price, point } from "../supabase/functions/maps/pricing.ts";
const store = {
  latitude: 5,
  longitude: -1,
  base_fee: 10,
  delivery_per_km: 2,
  visit_per_km: 3,
  free_over: 100,
  radius_km: 8,
  pickup: true,
};
const route = { distanceMeters: 8000, duration: "601s" };
test("Coordinates allow zero and reject missing and invalid pin values", () => {
  assert.deepEqual(point({ latitude: 0, longitude: 0, label: "test" }), {
    latitude: 0,
    longitude: 0,
  });
  for (const latitude of [undefined, null, 91, "0", NaN])
    assert.throws(() => point({ latitude, longitude: 0 }));
});
test("Road fees use the base once and round to pesewas", () => {
  const q = price(store, route, false, 99, false);
  assert.equal(q.fee, 26);
  assert.equal(q.minutes, 11);
  assert.equal(
    price(store, { distanceMeters: 1234 }, false, 5, false).fee,
    12.47,
  );
  assert.equal(price(store, route, false, 100, false).fee, 0);
  assert.equal(price(store, route, true, 100, false).fee, 24);
});
test("Coverage applies even to free orders, pickup needs permission", () => {
  assert.throws(() =>
    price(store, { distanceMeters: 8001 }, false, 150, false),
  );
  assert.throws(() => price(store, undefined, false, 50, false));
  assert.throws(() =>
    price({ ...store, pickup: false }, route, false, 10, true),
  );
  assert.equal(price(store, route, false, 10, true).fee, 0);
});

import { geoapify } from "../supabase/functions/maps/geoapify.ts";
import { mapState, receive } from "../src/maps/mapState.js";
import { mapPage } from "../src/maps/mapPage.js";
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

test("OpenFreeMap receives longitude first and returns only valid pin and marker events", () => {
  const origin = { latitude: 5.55, longitude: -0.2 };
  const row = {
    ...origin,
    title: "Shop",
    kind: "store",
    place_id: "one",
    privateField: "omit",
  };
  const picks = [];
  const props = {
    pin: origin,
    center: origin,
    places: [row],
    onPick: (p) => picks.push(p),
    select: (p) => picks.push(p),
  };
  const state = JSON.parse(mapState(props));
  assert.equal(state.dark, false);
  assert.equal(JSON.parse(mapState({ ...props, dark: true })).dark, true);
  assert.deepEqual(state.pin, [-0.2, 5.55]);
  assert.equal(state.places[0].privateField, undefined);
  receive({ type: "pick", ...origin }, props);
  receive({ type: "pick", latitude: null, longitude: 1 }, props);
  receive({ type: "select", id: "storeone" }, props);
  assert.deepEqual(picks, [origin, row]);
});
test("the three isolated map pages render pins and forward clicks with a stub MapLibre renderer", () => {
  for (const file of [
    "../../tagitadmin/src/maps/mapPage.js",
    "../../tagitstorefront/components/mapPage.js",
  ]) {
    if (!existsSync(new URL(file, import.meta.url))) continue;
    assert.equal(
      readFileSync(new URL(file, import.meta.url), "utf8"),
      readFileSync(new URL("../src/maps/mapPage.js", import.meta.url), "utf8"),
    );
  }
  const messages = [],
    events = {},
    markers = [],
    camera = [],
    offsets = {},
    elements = {},
    controls = [],
    layers = [];
  let zoom = 17,
    night = false;
  function querySelector(selector) {
    return (elements[selector] ??= {
      setAttribute(name, value) {
        this[name] = value;
      },
      classList: {
        toggle: (key, value) => {
          assert.equal(key, "night");
          night = value;
        },
      },
    });
  }
  const window = {
    addEventListener: () => {},
    ReactNativeWebView: { postMessage: (s) => messages.push(JSON.parse(s)) },
  };
  const maplibregl = {
    Map: class {
      constructor(options) {
        assert.equal(
          options.style,
          "https://tiles.openfreemap.org/styles/positron",
        );
      }
      addControl(control, position) {
        if (position === "top-right")
          controls.push(control.onAdd?.() ?? control);
      }
      once(k, f) {
        events[k] = f;
      }
      getStyle() {
        return {
          layers: [
            { "source-layer": "building", source: "planet" },
            { type: "symbol", id: "labels", layout: { "text-field": "name" } },
          ],
        };
      }
      addLayer(layer, before) {
        assert.equal(before, "labels");
        layers.push(layer);
      }
      setLayoutProperty(id, key, value) {
        layers.find((layer) => layer.id === id).layout[key] = value;
      }
      stop() {}
      easeTo(options) {
        zoom = options.zoom;
        camera.push(options);
      }
      on(k, f) {
        events[k] = f;
      }
      getZoom() {
        return zoom;
      }
      jumpTo(options) {
        camera.push(options.zoom);
      }
    },
    AttributionControl: class {},
    NavigationControl: class {},
    Marker: class {
      remove() {}
      setLngLat(p) {
        markers.push(p);
        return this;
      }
      addTo() {
        return this;
      }
      on() {}
    },
  };
  vm.runInNewContext(mapPage.split("<script>")[1].split("</script>")[0], {
    document: {
      querySelector,
      documentElement: {
        style: { setProperty: (key, value) => (offsets[key] = value) },
      },
    },
    window,
    maplibregl,
    setTimeout: () => {},
    clearTimeout: () => {},
  });
  assert.equal(messages[0].type, "ready");
  window.updateMap({ center: [-1, 5], zoom: 14, editable: true, pin: [-1, 5] });
  assert.deepEqual(markers, [[-1, 5]]);
  events.click({ lngLat: { lat: 6, wrap: () => ({ lng: -2 }) } });
  assert.deepEqual(messages[1], { type: "pick", latitude: 6, longitude: -2 });
  const moved = { center: [-2, 6], zoom: 14, editable: true, bottom: 140 };
  window.updateMap(moved);
  assert.equal(offsets["--bottom"], "140px");
  assert.deepEqual(camera, [14, 17]);
  window.updateMap({ ...moved, recenter: 1 });
  assert.deepEqual(camera, [14, 17, 14]);
  events.load();
  assert.equal(elements["#views"].hidden, false);
  assert.equal(controls[0], elements["#views"]);
  assert.ok(controls[1] instanceof maplibregl.NavigationControl);
  assert.match(mapPage, /id="flat".*id="city".*id="night"/s);
  assert.equal(layers[0].type, "fill-extrusion");
  assert.equal(layers[0].source, "planet");
  assert.equal(layers[0].layout.visibility, "none");
  zoom = 12;
  elements["#city"].onclick();
  assert.equal(camera.at(-1).pitch, 55);
  assert.equal(zoom, 16);
  assert.equal(layers[0].layout.visibility, "visible");
  const dark = { ...moved, recenter: 1, dark: true };
  window.updateMap(dark);
  window.updateMap(dark);
  assert.equal(night, true);
  assert.equal(camera.at(-1).pitch, 55);
  assert.equal(elements["#city"]["aria-pressed"], "true");
  const toggle = elements["#night"];
  toggle.onclick();
  assert.equal(night, false);
  assert.equal(toggle["aria-pressed"], "false");
  window.updateMap({ ...dark, bottom: 160 });
  assert.equal(night, false);
  assert.equal(camera.at(-1).pitch, 55);
  toggle.onclick();
  assert.equal(night, true);
  assert.equal(toggle["aria-pressed"], "true");
  elements["#flat"].onclick();
  assert.equal(zoom, 12);
  assert.equal(camera.at(-1).pitch, 0);
  assert.equal(layers[0].layout.visibility, "none");
  assert.equal(night, true);
  window.updateMap({ ...dark, dark: false });
  assert.equal(night, false);
  assert.equal(messages.length, 2);
});
test("Geoapify request order, Ghana search bias, meters and seconds", async () => {
  const api = geoapify("fake", async (url) => {
    assert.equal(url.origin, "https://api.geoapify.com");
    if (url.pathname === "/v1/geocode/search") {
      assert.equal(url.searchParams.get("bias"), "countrycode:gh");
      return Response.json({
        results: [{ lat: 5, lon: -1, formatted: "Store" }],
      });
    }
    assert.equal(url.pathname, "/v1/routing");
    assert.equal(url.searchParams.get("waypoints"), "5,-1|5.1,-1.1");
    return Response.json({
      features: [{ properties: { distance: 8000, time: 601 } }],
    });
  });
  const [origin] = await api.search("store");
  assert.deepEqual(origin, { latitude: 5, longitude: -1, label: "Store" });
  const drive = await api.drive(origin, { latitude: 5.1, longitude: -1.1 });
  assert.equal(price(store, drive, false, 30, false).fee, 26);
  assert.equal(price(store, drive, false, 30, false).minutes, 11);
});
test("missing key, quota and missing road routes never produce a free road quote", async () => {
  await assert.rejects(geoapify(undefined).search("shop"), /GPS/);
  await assert.rejects(geoapify(undefined).drive(store, store), /unavailable/);
  await assert.rejects(
    geoapify("fake", async () => new Response("", { status: 429 })).drive(
      store,
      store,
    ),
    /unavailable/,
  );
  await assert.rejects(
    geoapify("fake", async () => Response.json({ features: [] })).drive(
      store,
      store,
    ),
    /No driving route/,
  );
});
