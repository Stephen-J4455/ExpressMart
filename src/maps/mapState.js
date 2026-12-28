const pair = (p) => [p.longitude, p.latitude];
export function mapState({
  center,
  pin,
  onPick,
  places = [],
  km,
  zoom,
  dark = false,
  bottom = 0,
  recenter = 0,
  selected,
}) {
  return JSON.stringify({
    type: "render",
    dark,
    center: pair(center),
    bottom,
    recenter,
    pin: pin ? pair(pin) : null,
    zoom: zoom ?? (km ? Math.max(2, 14 - Math.log2(km)) : 15),
    editable: !!onPick,
    places: places.map((p) => ({
      pos: pair(p),
      active: p === selected,
      image: p.image,
      service: p.kind === "service",
      title: String(p.title || "Business"),
      id: p.kind + p.place_id,
      color: p.blocked
        ? "#bf3641"
        : p.published === false
          ? "#68758a"
          : p.kind === "service"
            ? "#8054cb"
            : "#00816f",
    })),
  });
}
export function receive(data, { onPick, onMove, select, places = [] }) {
  if (data?.type === "select") {
    const place = places.find((p) => p.kind + p.place_id === data.id);
    if (place) select?.(place);
    return;
  }
  const { latitude, longitude } = data || {};
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return;
  if (data.type === "pick") onPick?.({ latitude, longitude });
  if (data.type === "move") onMove?.({ latitude, longitude });
}
