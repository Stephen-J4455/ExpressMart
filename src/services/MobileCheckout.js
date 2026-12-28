import { useEffect, useState, useRef } from "react";
import {
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
  Text,
  Pressable,
  TextInput,
} from "react-native";
import { supabase } from "../lib/supabase";
import { useTheme } from "../context/ThemeContext";

async function request(action, params) {
  const { data, error } = await supabase.functions.invoke("service-payment", {
    body: { action, ...params },
  });
  if (error || data?.error)
    throw Error(
      data?.error ||
        (await error?.context?.json?.().catch(() => null))?.error ||
        "Could not check payment. Please try again.",
    );
  return data;
}
let show;
export async function directCheckout(purpose) {
  const result = await request("telco-direct", { purpose });
  if (result.gateway === "paystack") return null;
  return mobileCheckout(result);
}
export function mobileCheckout(charge) {
  if (charge.status === "paid") return Promise.resolve(charge);
  if (!show) throw Error("Checkout unavailable");
  return new Promise((resolve, reject) => show({ charge, resolve, reject }));
}
export function MobileCheckout() {
  const [job, set] = useState(null);
  const current = useRef(null);
  useEffect(() => {
    show = (next) => {
      if (current.current)
        return next.reject(Error("A checkout is already open"));
      current.current = next;
      set(next);
    };
    return () => {
      show = null;
      current.current?.reject(Error("Checkout closed"));
      current.current = null;
    };
  }, []);
  return job ? (
    <Prompt
      charge={job.charge}
      finish={(err) => {
        current.current = null;
        set(null);
        if (err) job.reject(Error(err));
        else job.resolve(job.charge);
      }}
    />
  ) : null;
}
function Prompt({ charge, finish }) {
  const { colors: c } = useTheme();
  const [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [network, choose] = useState("mtn");
  const [sent, setSent] = useState(charge.started),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const lock = useRef(false);
  const id = charge.id;
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const r = await request(sent ? "telco-status" : "telco-collect", {
        id,
        name,
        phone,
        network,
      });
      if (r.status === "paid") return finish();
      if (r.status === "failed")
        return finish("Payment failed. You can start a new checkout.");
      if (r.status !== "pending") return finish("Contact support with " + id);
      setSent(true);
      setMessage("Approve the prompt on your phone. Checking payment…");
    } catch (e) {
      setMessage(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!sent) return;
    const timer = setInterval(submit, 6000);
    return () => clearInterval(timer);
  }, [sent]);
  const close = async () => {
    if (lock.current) return;
    lock.current = true;
    if (!sent) await request("telco-dismiss", { id }).catch(() => {});
    finish(
      sent
        ? "Payment may still complete. Check its status before paying again."
        : "Checkout closed",
    );
  };
  const input = {
    color: c.dark,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 20,
          backgroundColor: "#0008",
        }}
      >
        <View
          style={{
            maxHeight: "90%",
            width: "100%",
            maxWidth: 440,
            alignSelf: "center",
            backgroundColor: c.surface,
            borderRadius: 22,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 22, gap: 16 }}
          >
            <Text style={{ color: c.muted, fontWeight: "700" }}>
              TelcoPay · Mobile Money
            </Text>
            <Text style={{ fontWeight: "800", fontSize: 28, color: c.dark }}>
              GH₵{Number(charge.amount).toFixed(2)}
            </Text>
            {!sent ? (
              <>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {Object.entries({
                    mtn: "MTN",
                    telecel: "Telecel",
                    at: "AT",
                  }).map(([k, v]) => (
                    <Pressable
                      key={k}
                      disabled={busy}
                      onPress={() => choose(k)}
                      style={{
                        flex: 1,
                        paddingVertical: 12,
                        borderRadius: 10,
                        backgroundColor:
                          k === network ? c.primary : c.surfaceAlpha,
                      }}
                    >
                      <Text
                        style={{
                          color: k === network ? c.onPrimary : c.dark,
                          textAlign: "center",
                          fontWeight: "700",
                        }}
                      >
                        {v}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={input}
                  editable={!busy}
                  placeholderTextColor={c.muted}
                  placeholder="Account holder name"
                  value={name}
                  onChangeText={setName}
                />
                <TextInput
                  style={input}
                  editable={!busy}
                  placeholderTextColor={c.muted}
                  placeholder="Mobile Money number"
                  keyboardType="phone-pad"
                  value={phone}
                  maxLength={10}
                  onChangeText={setPhone}
                />
              </>
            ) : null}
            {!!message && (
              <Text accessibilityRole="alert" style={{ color: c.dark }}>
                {message}
              </Text>
            )}
            <Pressable
              disabled={busy}
              onPress={submit}
              style={{
                padding: 16,
                borderRadius: 14,
                backgroundColor: c.primary,
              }}
            >
              <Text
                style={{
                  color: c.onPrimary,
                  fontWeight: "700",
                  textAlign: "center",
                }}
              >
                {busy
                  ? "Please wait…"
                  : sent
                    ? "Check payment"
                    : "Send MoMo prompt"}
              </Text>
            </Pressable>
            <Text selectable style={{ color: c.muted, fontSize: 11 }}>
              Reference · {id}
            </Text>
            <Pressable disabled={busy} onPress={close}>
              <Text style={{ textAlign: "center", padding: 10, color: c.dark }}>
                Close
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
