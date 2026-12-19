// Public build settings only. Use the same HTTPS origin as the Worker.
// Enable migration only for a build upgrading the original installation.
export const deployment = {
  origin: 'https://crank.example',
  migrateLegacy: false,
  google: false,
  apple: false,
};
