import { point } from "./pricing.ts";

export function geoapify(key: string | undefined, request = fetch) {
  async function query(path: string, params: Record<string, string>) {
    if (!key) {
      throw Error(
        path === "routing"
          ? "Road estimates are unavailable. Please try again later."
          : "Address search is unavailable. Use GPS or tap the map.",
      );
    }
    const url = new URL("https://api.geoapify.com/v1/" + path);
    url.search = new URLSearchParams({ ...params, apiKey: key }).toString();
    // Keep provider errors and URLs (including the secret and coordinates) private.
    try {
      const response = await request(url, {
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      });
      if (response.ok) return await response.json();
    } catch {
      /* Use the same safe response for timeouts and malformed replies. */
    }
    throw Error("Map lookup unavailable. Try again later.");
  }
  return {
    async search(text: string) {
      const data = await query("geocode/search", {
        text: text.trim().slice(0, 180),
        bias: "countrycode:gh",
        format: "json",
        limit: "5",
      });
      return (data.results || []).map((
        p: { lat: number; lon: number; formatted: string },
      ) => ({
        ...point({ latitude: p.lat, longitude: p.lon }),
        label: p.formatted,
      }));
    },
    async drive(origin: unknown, destination: unknown) {
      const waypoints = [origin, destination].map((p) => {
        const { latitude, longitude } = point(p);
        return latitude + "," + longitude;
      }).join("|");
      const result = await query("routing", {
        waypoints,
        mode: "drive",
        units: "metric",
        format: "geojson",
      });
      const route = result.features?.[0]?.properties;
      if (
        !Number.isFinite(route?.distance) || route.distance < 0 ||
        !Number.isFinite(route.time) || route.time < 0
      ) throw Error("No driving route found");
      return {
        distanceMeters: Math.round(route.distance),
        duration: route.time,
      };
    },
  };
}
