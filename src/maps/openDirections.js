import { ActionSheetIOS, Alert, Linking, Platform } from "react-native";

export async function openDirections({ latitude, longitude }) {
  const destination = `${latitude},${longitude}`;
  const web = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=;${destination}`;

  async function open(url) {
    try {
      await Linking.openURL(url);
    } catch {
      if (url !== web) return open(web);
      Alert.alert("Could not open directions", `Destination: ${destination}`);
    }
  }

  // Let Android resolve the user's default map app or show its chooser.
  if (Platform.OS === "android") return open(`geo:0,0?q=${destination}`);
  if (Platform.OS !== "ios") return open(web);

  const apps = [
    { name: "Apple Maps", url: `maps://?daddr=${destination}` },
    { name: "Google Maps", url: `comgooglemaps://?daddr=${destination}` },
    { name: "Waze", url: `waze://?ll=${destination}&navigate=yes` },
  ];
  const available = await Promise.all(
    apps.map(({ url }) => Linking.canOpenURL(url).catch(() => false)),
  );
  const installed = apps.filter((_, index) => available[index]);
  if (!installed.length) return open(web);
  if (installed.length === 1) return open(installed[0].url);

  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: "Open directions in",
      options: [...installed.map((app) => app.name), "Cancel"],
      cancelButtonIndex: installed.length,
    },
    (index) => {
      if (installed[index]) open(installed[index].url);
    },
  );
}
