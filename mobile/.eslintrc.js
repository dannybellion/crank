module.exports = {
  root: true,
  extends: '@react-native',
  rules: {
    // Text outside a <Text> closes the app in release builds.
    'react-native/no-raw-text': ['error', { skip: ['T'] }],
  },
};
