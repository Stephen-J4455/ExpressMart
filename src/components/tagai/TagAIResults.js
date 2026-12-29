import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useTheme } from "../../context/ThemeContext";
import { money, priceLabel } from "../../services/marketplace/model";

export function TagAIApproval({ approval }) {
  const { colors } = useTheme();
  if (!approval) return null;
  return (
    <Modal transparent animationType="fade" onRequestClose={() => approval.finish(false)}>
      <View style={{ flex: 1, backgroundColor: "#0008", justifyContent: "center", alignItems: "center", padding: 24 }}>
        <View accessibilityViewIsModal style={{ width: "100%", maxWidth: 420, maxHeight: "85%", padding: 22, gap: 18, backgroundColor: colors.surface, borderRadius: 22 }}>
          <Text style={{ color: colors.dark, fontSize: 19, fontWeight: "700" }}>Review Tag AI’s action</Text>
          <ScrollView><Text style={{ color: colors.dark, lineHeight: 22 }}>{approval.description}</Text></ScrollView>
          <View style={{ flexDirection: "row", gap: 12 }}>
            {[false,true].map(accepted => (
              <Pressable key={String(accepted)} accessibilityRole="button" onPress={() => approval.finish(accepted)}
                style={{ flex: 1, alignItems: "center", padding: 14, borderRadius: 14, backgroundColor: accepted ? colors.primary : colors.background }}>
                <Text style={{ color: accepted ? "#fff" : colors.dark, fontWeight: "700" }}>{accepted ? "Confirm" : "Cancel"}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function details(kind, row) {
  const rating = row.total_ratings ? Number(row.rating).toFixed(1)+" ★ ("+row.total_ratings+")" : "No ratings yet";
  switch (kind) {
    case "orders":
      return ["Order #"+row.order_number, money(row.total), row.vendor, row.status.replaceAll("_"," ")];
    case "bookings":
      return [row.title, row.status.replaceAll("_"," "), new Date(row.starts_at).toLocaleString(), row.amount == null ? "Price pending" : (row.fee_only ? "Booking fee " : "")+money(row.amount)];
    case "stores":
      return [row.name, row.is_verified ? "Verified store" : "Store", row.location, rating];
    case "services":
      return [row.title, priceLabel(row), row.seller?.name, row.area?.location, rating];
    default:
      return [row.title, money(row.price*(1-(row.discount||0)/100)), row.seller_id?.name, rating, row.category];
  }
}

export function TagAIResults({ message, openResult, disabled }) {
  const {colors} = useTheme();
  const groups = message.comparison ? [message.comparison] : ["services","stores","orders","bookings"];
  return groups.map(kind => {
    const rows = message[kind];
    if (!rows?.length) return null;
    return (
      <View key={kind} style={{ marginTop: 10, gap: 8 }}>
        <Text style={{ color: colors.muted, fontWeight: "600" }}>
          {message.comparison ? "Compare " : ""}{kind[0].toUpperCase()+kind.slice(1)} · {rows.length}
        </Text>
        <ScrollView horizontal contentContainerStyle={{gap: 10, paddingBottom: 6}}>
          {rows.map((row,index) => (
            <Pressable key={row.id} disabled={disabled} accessibilityRole="button" onPress={() => openResult(kind,row.id,message)}
              style={{ width: 168, gap: 7, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
              {details(kind,row).map((value,i) => (
                <Text key={i} numberOfLines={2} style={{ minHeight: i===0 ? 40 : 20, lineHeight: 20, fontWeight: i<2 ? "700" : "400", color: i===0 ? colors.dark : i===1 ? colors.primary : colors.muted }}>
                  {i===0 ? (index+1)+". " : ""}{String(value || "—")}
                </Text>
              ))}
              <Text style={{marginTop:"auto",color:colors.primary,fontWeight:"600"}}>View details →</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  });
}
