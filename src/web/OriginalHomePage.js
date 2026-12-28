import React from "react";
import { NavigationIndependentTree } from "@react-navigation/native";
import App from "../../App";

export default function OriginalHomePage({ serviceId }) {
  return (
    <NavigationIndependentTree>
      <App serviceId={serviceId} />
    </NavigationIndependentTree>
  );
}
