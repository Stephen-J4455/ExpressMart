import React from "react";
import { NavigationIndependentTree } from "@react-navigation/native";
import App from "../../App";

export default function OriginalHomePage({ serviceId, authPage }) {
  return (
    <NavigationIndependentTree>
      <App serviceId={serviceId} authPage={authPage} />
    </NavigationIndependentTree>
  );
}
