const { withProjectBuildGradle, withGradleProperties } = require("expo/config-plugins");

// Ninja schedules C++ jobs independently of Gradle's worker limit.
const nativeLimits = `
subprojects { module ->
    if (module.name in ["app", "shopify_react-native-skia"]) {
        module.plugins.withId(module.name == "app" ? "com.android.application" : "com.android.library") {
            module.android.defaultConfig.externalNativeBuild.cmake.arguments.addAll([
                "-DCMAKE_JOB_POOLS=tagit_compile=2",
                "-DCMAKE_JOB_POOL_COMPILE=tagit_compile"
            ])
        }
    }
}
`;

module.exports = function withAndroidBuildLimits(config) {
  config = withGradleProperties(config, (config) => {
    const properties = config.modResults;
    const parallelProperty = properties.find(
      (property) => property.type === "property" && property.key === "org.gradle.parallel",
    );

    if (parallelProperty) {
      parallelProperty.value = "false";
    } else {
      properties.push({
        type: "property",
        key: "org.gradle.parallel",
        value: "false",
      });
    }

    return config;
  });

  return withProjectBuildGradle(config, (config) => {
    const { contents, language } = config.modResults;
    if (language !== "groovy") {
      throw new Error("withAndroidBuildLimits requires a Groovy project build.gradle");
    }
    if (!contents.includes("CMAKE_JOB_POOL_COMPILE=tagit_compile")) {
      // React Native's root plugin triggers immediate evaluation of :app.
      const rootPlugin = /apply plugin: ["']com\.facebook\.react\.rootproject["']/;
      if (!rootPlugin.test(contents)) {
        throw new Error("Cannot locate React Native root plugin in build.gradle");
      }
      config.modResults.contents = contents.replace(rootPlugin, nativeLimits + "\n$&");
    }
    return config;
  });
};
