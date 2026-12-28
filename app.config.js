module.exports = ({ config }) => ({
  ...config,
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
