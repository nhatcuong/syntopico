const { withPodfileProperties } = require('expo/config-plugins');

// SDK 55 / RN 0.83.6's prebuilt core omits symbols used by the debug dev launcher.
// https://github.com/expo/expo/issues/45960
module.exports = function withIosDevSourceBuild(config, { enabled = false } = {}) {
  return withPodfileProperties(config, config => {
    if (enabled) config.modResults['ios.buildReactNativeFromSource'] = 'true';
    else delete config.modResults['ios.buildReactNativeFromSource'];
    return config;
  });
};
