const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
// Keep private deployment overrides outside source control.
const local = require('path').join(__dirname, 'deployment.local.ts');
const config = {
  resolver: {
    resolveRequest(context, name, platform) {
      if (name === './deployment' && require('fs').existsSync(local)) {
        return { type: 'sourceFile', filePath: local };
      }
      return context.resolveRequest(context, name, platform);
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
