export const money = (n) => "GH₵" + Number(n).toFixed(2);
export function priceLabel(x) {
  if (x.pricing === "after_service") return "Price after service";
  if (x.pricing === "quote") return "Request a quote";
  return (
    (["starting", "packages"].includes(x.pricing) ? "From " : "") +
    money(x.price) +
    ({ daily: " / day", hourly: " / hour" }[x.pricing] || "")
  );
}
export const current = (until) => Date.parse(until) > Date.now();
export const rating = (x) =>
  x.reviews?.length
    ? (x.reviews.reduce((n, r) => n + r.rating, 0) / x.reviews.length).toFixed(
        1,
      )
    : null;
export function distance(area, origin) {
  if (!origin || area?.latitude == null || area?.longitude == null) return null;
  const rad = (x) => (x * Math.PI) / 180;
  const d =
    Math.sin(rad(area.latitude - origin[0]) / 2) ** 2 +
    Math.cos(rad(area.latitude)) *
      Math.cos(rad(origin[0])) *
      Math.sin(rad(area.longitude - origin[1]) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(Math.min(1, d))) * 10) / 10;
}
export function coordinates(value) {
  const parts = value.split(",").map((x) => x.trim());
  if (
    parts.length !== 2 ||
    parts.some((v) => !v || !Number.isFinite(Number(v))) ||
    Math.abs(parts[0]) > 90 ||
    Math.abs(parts[1]) > 180
  )
    return null;
  return parts.map(Number);
}
export function rankServices(
  items,
  {
    query = "",
    category,
    mode,
    following = [],
    origin,
    area = "",
    interests = [],
  } = {},
) {
  const score = (x) =>
    (current(x.sponsored_until) ? 50 : 0) +
    (current(x.featured_until) ? 25 : 0) +
    (following.includes(x.seller_id) ? 10 : 0) +
    (interests.includes(x.category) ? 6 : 0) +
    (current(x.seller?.plan?.premium_until) ? 2 : 0) +
    Number(rating(x) || 0);
  return items
    .filter((x) => {
      const body = [
        x.title,
        x.category,
        x.specialty,
        x.description,
        x.area?.location,
        x.seller?.name,
        ...(x.area?.modes || []),
      ]
        .join(" ")
        .toLowerCase();
      return (
        (!category || x.category === category) &&
        (!mode || x.area?.modes.includes(mode)) &&
        (!area ||
          x.area?.location
            ?.toLowerCase()
            .includes(area.trim().toLowerCase())) &&
        query
          .toLowerCase()
          .trim()
          .split(/\s+/)
          .every((t) => body.includes(t))
      );
    })
    .map((x) => ({ ...x, km: distance(x.area, origin) }))
    .filter((x) => !origin || x.km != null)
    .sort((a, b) => (origin ? a.km - b.km : score(b) - score(a)));
}
export function homeServiceRows(services, following, onlyFollowed = false) {
  const visible = services.filter(
    (x) =>
      x.status === "active" &&
      x.seller &&
      (!onlyFollowed || following.includes(x.seller_id)),
  );
  return rankServices(visible, { following }).map((service) => ({
    __type: "service",
    id: "service-" + service.id,
    service,
  }));
}

export function mixServices(products, services) {
  if (!services.length) return products;
  const rows = [],
    n = services.length;
  let i = 0;
  for (const product of products) {
    rows.push(product);
    if (rows.length % 5 === 3 && i < n) rows.push(services[i++]);
  }
  if (!products.length) return services;
  if (!i) rows.push(services[0]);
  return rows;
}
export const timeText = (t) => new Date(t).toISOString().slice(11, 16);
export const dayText = (t) => new Date(t).toISOString().slice(0, 10);
export function minutes(s) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))
    throw Error("Use 24-hour times such as 09:00");
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
export const clock = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");

export function sessionLength(f) {
  if (f.pricing === "daily") return minutes(f.closes) - minutes(f.opens);
  return f.pricing === "hourly" ? 60 : Number(f.duration);
}

export function serviceStepError(step, f) {
  const integer = (v, min, max) =>
    /^\d+$/.test(String(v)) && Number(v) >= min && Number(v) <= max;
  const price = (v) =>
    /^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(String(v)) &&
    Number(v) > 0 &&
    Number(v) < 1e10;
  switch (step) {
    case "Details":
      if (!f.category) return "Select a category.";
      if (f.title.trim().length < 3 || f.title.trim().length > 120)
        return "Use 3 to 120 characters for the service title.";
      if (f.description.trim().length < 5 || f.description.length > 4000)
        return "Use 5 to 4,000 characters for the description.";
      break;
    case "Pricing":
      if (f.pricing === "packages") {
        const names = f.packages.map((p) => p.label.trim());
        if (
          !names.length ||
          names.some((n) => !n || n.length > 80) ||
          f.packages.some((p) => !price(p.price))
        )
          return "Give every package a name of up to 80 characters and a positive price with up to two decimal places.";
        if (new Set(names).size !== names.length)
          return "Give each package a different name.";
      } else if (
        !["after_service", "quote"].includes(f.pricing) &&
        !price(f.price)
      )
        return "Enter a positive price with up to two decimal places.";
      if (f.pricing !== "after_service" && !integer(f.deposit, 0, 100))
        return "Enter a whole deposit percentage from 0 to 100.";
      break;
    case "Location":
      if (!f.modes.length) return "Select at least one service mode.";
      if (!f.location.trim() && f.modes.some((m) => m !== "Online"))
        return "Enter the town or neighbourhood where you work.";
      if (!integer(f.radius, 0, 1000))
        return "Enter a whole coverage radius from 0 to 1,000 km.";
      if (f.point && !coordinates(f.point))
        return "Choose a pin or enter valid latitude and longitude.";
      break;
    case "Availability":
      if (!f.days.length) return "Choose at least one working day.";
      try {
        const span = minutes(f.closes) - minutes(f.opens);
        if (span <= 0) return "Closing time must be after opening time.";
        if (!integer(sessionLength(f), 15, 720))
          return "A session must last between 15 minutes and 12 hours.";
        if (span < sessionLength(f))
          return "Allow enough time for at least one session each day.";
      } catch (error) {
        return error.message;
      }
  }
  return "";
}
