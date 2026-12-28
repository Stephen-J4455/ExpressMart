import { geoapify } from "./geoapify.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { point, price } from "./pricing.ts";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { headers, status });
const { search, drive } = geoapify(Deno.env.get("GEOAPIFY_API_KEY"));
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  try {
    const token = req.headers.get("Authorization")?.replace(/^Bearer /i, "");
    if (!token) return reply({ error: "Sign in first" }, 401);
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return reply({ error: "Sign in first" }, 401);
    const b = await req.json();
    const read = async (q: PromiseLike<any>) => {
      const { data, error } = await q;
      if (error) throw Error("Could not load map information");
      return data;
    };
    if (!await read(db.rpc("map_allow", { account_id: user.id }))) {
      throw Error("Please wait a minute before trying again");
    }
    if (b.trip) {
      const participant = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: "Bearer " + token } } },
      );
      const trip = await read(
        participant.rpc("trip_action", {
          op: "eta",
          job: b.trip,
          subject: b.kind,
        }),
      );
      if (!trip) throw Error("Trip location expired");
      const route = await drive(trip.origin, trip.destination);
      return reply({ minutes: Math.ceil(route.duration / 60) });
    }
    if (b.search) {
      return reply({ places: await search(String(b.search)) });
    }
    const visit = !!b.serviceId, pickup = !visit && b.pickup === true;
    const subtotals: Record<string, number> = {};
    if (visit) {
      const s = await read(
        db.from("express_services").select("seller_id").eq("id", b.serviceId)
          .eq("status", "active").single(),
      );
      subtotals[s.seller_id] = 0;
    } else {
      const cart = await read(
        db.from("express_carts").select("id").eq("user_id", user.id).order(
          "created_at",
          { ascending: false },
        ).limit(1).single(),
      );
      const items = await read(
        db.from("express_cart_items").select(
          "quantity,price,product:express_products(seller_id,price)",
        ).eq("cart_id", cart.id),
      );
      for (const i of items) {
        const id = i.product.seller_id;
        subtotals[id] = (subtotals[id] || 0) +
          Number(i.price ?? i.product.price) * i.quantity;
      }
    }
    const ids = Object.keys(subtotals);
    if (!ids.length) throw Error("Your cart is empty");
    const stores = await read(
      db.from("express_store_maps").select("*,seller:express_sellers(name)").in(
        "seller_id",
        ids,
      ).eq("published", true).eq("blocked", false),
    );
    const canPickup = !visit && stores.length === ids.length &&
      stores.every((s: any) => s.pickup);
    if (pickup && !canPickup) throw Error("Pickup unavailable");
    const active = stores.filter((s: any) =>
      pickup || s.radius_km > 0 ||
      (visit
        ? s.visit_per_km > 0
        : s.delivery_per_km > 0 || s.base_fee > 0 || s.free_over > 0)
    );
    if (!active.length) return reply({ routes: {}, canPickup });
    const dest = pickup ? {} : b.addressId && !visit
      ? await read(
        db.from("express_addresses").select("*").eq("id", b.addressId).eq(
          "user_id",
          user.id,
        ).single(),
      )
      : point(b.pin);
    // Reuse only the signed-in user's recent distances for identical endpoints.
    const recent = pickup ? [] : await read(
      db.from("express_route_quotes").select("routes,destination")
        .eq("user_id", user.id).gt(
          "created_at",
          new Date(Date.now() - 300000).toISOString(),
        ).order("created_at", { ascending: false }).limit(8),
    );
    const routes: Record<string, unknown> = {};
    for (let offset = 0; offset < active.length; offset += 4) {
      await Promise.all(
        active.slice(offset, offset + 4).map(async (s: any) => {
          const cached = recent.find((q: any) =>
            q.routes[s.seller_id]?.provider === "geoapify" &&
            q.destination.latitude === dest.latitude &&
            q.destination.longitude === dest.longitude &&
            q.routes[s.seller_id]?.origin[0] === s.latitude &&
            q.routes[s.seller_id]?.origin[1] === s.longitude
          )?.routes[s.seller_id];
          const route = pickup ? { distanceMeters: 0 } : cached
            ? {
              distanceMeters: cached.meters,
              duration: cached.minutes * 60,
            }
            : await drive(s, dest);
          routes[s.seller_id] = {
            ...price(s, route, visit, subtotals[s.seller_id], pickup),
            name: s.seller.name,
            provider: "geoapify",
          };
        }),
      );
    }
    const q = await read(
      db.from("express_route_quotes").insert({
        user_id: user.id,
        address_id: visit ? null : b.addressId || null,
        service_id: b.serviceId || null,
        destination: dest,
        routes,
      }).select("id").single(),
    );
    return reply({ id: q.id, routes, canPickup });
  } catch (e) {
    return reply({
      error: e instanceof Error && e.constructor === Error
        ? e.message
        : "Map request failed. Please retry.",
    });
  }
});
