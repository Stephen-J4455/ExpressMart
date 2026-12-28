module.exports = ({ config }) => ({
  ...config,
  // Android production build 21 predates the iOS map scheme declaration.
  ...(process.env.TAGIT_ANDROID_BUILD_21 === "1" && {
    ios: {
      ...config.ios,
      infoPlist: Object.fromEntries(Object.entries(config.ios.infoPlist).filter(
        ([key]) => key !== "LSApplicationQueriesSchemes"
      )),
    },
  }),
  plugins: [
    ...(config.plugins || []),
    ["expo-location", {
      locationWhenInUsePermission: "Use your location to find nearby shops, choose a pin or share an active trip.",
      locationAlwaysAndWhenInUsePermission: false,
      locationAlwaysPermission: false,
      motionUsagePermission: false,
    }],
  ],
});
