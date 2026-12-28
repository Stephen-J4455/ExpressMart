import { useState, useEffect } from "react";
import { AppState, Share } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { supabase } from "../lib/supabase";
import {
  Btn,
  Panel,
  Page,
  T,
  Field,
  useTask,
} from "../services/marketplace/ui";
import { result, useResource } from "../services/marketplace/api";
import {
  MapCredit,
  lookup,
  locate,
  Directions,
  valid,
  coords,
} from "./Location";
import ExpandableMap from "./ExpandableMap";
const action = (op, job, subject, point) =>
  result(
    supabase.rpc("trip_action", {
      op,
      job,
      subject,
      ...(point ? { lat: point.latitude, lng: point.longitude } : {}),
    }),
  );
export function Trip({ job, kind = "order", provider, rider, destination }) {
  const focused = useIsFocused(),
    [eta, estimate] = useState(null),
    [sharing, start] = useState(false),
    [point, set] = useState(null),
    [error, warn] = useState(""),
    [code, invite] = useState("");
  const { run, working } = useTask();
  useEffect(() => {
    if (!focused) {
      start(false);
      set(null);
      return;
    }
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase
        .from("express_trip_points")
        .select("latitude,longitude,updated_at")
        .eq("job_id", job)
        .eq("kind", kind)
        .maybeSingle();
      if (active) {
        set(error ? null : data);
        if (error || !data) estimate(null);
      }
    };
    refresh();
    const timer = setInterval(refresh, 15000);
    const channel = supabase
      .channel("trip-" + job + "-" + Math.random())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "express_trip_points",
          filter: "job_id=eq." + job,
        },
        refresh,
      )
      .subscribe();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") start(false);
    });
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
      supabase.removeChannel(channel);
    };
  }, [job, kind, focused]);
  useEffect(() => {
    if (!sharing || !focused) return;
    let active = true,
      timer,
      pending;
    const send = async () => {
      try {
        const p = await locate();
        if (!active) return;
        pending = action("send", job, kind, p);
        await pending;
        if (active) timer = setTimeout(send, 12000);
      } catch (e) {
        if (active) {
          warn(e.message);
          start(false);
        }
      }
    };
    send();
    return () => {
      active = false;
      clearTimeout(timer);
      Promise.resolve(pending)
        .catch(() => {})
        .then(() => action("stop", job, kind))
        .catch(() => {});
    };
  }, [sharing, focused, job, kind]);
  return (
    <Panel>
      <T big>Trip location</T>
      {point ? (
        <>
          <ExpandableMap
            title="Live trip"
            detail={
              eta ||
              "Updated " + new Date(point.updated_at).toLocaleTimeString()
            }
            center={coords(point)}
            pin={coords(point)}
          />
          {valid(destination) && (
            <Btn
              disabled={working}
              secondary
              onPress={() =>
                run(async () => {
                  const result = await lookup({ trip: job, kind });
                  estimate(
                    result.minutes +
                      " min remaining · checked " +
                      new Date().toLocaleTimeString(),
                  );
                })
              }
            >
              {eta || "Estimate arrival"}
            </Btn>
          )}
          {!!eta && <MapCredit />}
          <T muted>Updated {new Date(point.updated_at).toLocaleTimeString()}</T>
        </>
      ) : (
        <T muted>No recent location shared</T>
      )}
      {valid(destination) && <Directions pin={destination} />}
      {(provider || rider) && (
        <>
          <T muted>
            Share with this trip’s participants while this screen is open.
            Points expire after two minutes.
          </T>
          <Btn
            onPress={() => {
              warn("");
              start(!sharing);
            }}
          >
            {sharing ? "Stop sharing" : "Share live location"}
          </Btn>
          {!!error && <T>{error}</T>}
        </>
      )}
      {provider && kind === "order" && (
        <>
          <Btn
            secondary
            disabled={working}
            onPress={() =>
              run(async () => {
                start(false);
                const { code } = await action("invite", job, kind);
                invite(code);
                await Share.share({
                  message:
                    "Tagit · Nearby → Join a delivery as rider. Code valid for 15 minutes: " +
                    code,
                });
              })
            }
          >
            Invite or replace rider
          </Btn>
          {!!code && <T selectable>{code}</T>}
          <Btn
            secondary
            onPress={() =>
              run(async () => {
                await action("revoke", job, kind);
                invite("");
              }, "Rider access removed")
            }
          >
            Revoke rider
          </Btn>
        </>
      )}
    </Panel>
  );
}
export function Rider() {
  const assignments = useResource(
    () => action("assignments", null, "order"),
    [],
  );
  const [code, edit] = useState(""),
    [trip, join] = useState(null),
    { working, run } = useTask();
  return (
    <Page title="Rider delivery" working={working}>
      {trip ? (
        <>
          <Trip rider job={trip.job} destination={trip.destination} />
          <Btn
            secondary
            onPress={() => {
              join(null);
              assignments.reload();
            }}
          >
            Other deliveries
          </Btn>
        </>
      ) : (
        <>
          {assignments.data?.map((t) => (
            <Btn key={t.job} secondary onPress={() => join(t)}>
              Resume delivery · {t.job.slice(0, 8)}
            </Btn>
          ))}
          <Field
            label="Invitation code"
            value={code}
            set={edit}
            autoCapitalize="none"
          />
          <Btn
            disabled={working}
            onPress={() =>
              run(async () => join(await action("join", code.trim(), "order")))
            }
          >
            Join delivery
          </Btn>
        </>
      )}
    </Page>
  );
}
