window.APP_BRAND = {
  appName: "Mimix",
  tagline: "Your Digital Card Binder",
  supportEmail: "mimixsupport@gmail.com",
  realtimeUrl: process.env.REALTIME_BRIDGE_URL || "http://localhost:4000",
};

window.APP_PLAN = {
  freeName: "Free",
  proName: "Pro",
  freeScanLimitMonthly: 3,
  proScanLimitMonthly: 30,
};

window.APP_ADS = {
  enabled: false,
  slots: {
    lists: "LISTS_SLOT_PLACEHOLDER",
    scannerTop: "SCANNER_TOP_SLOT_PLACEHOLDER",
    scannerBottom: "SCANNER_BOTTOM_SLOT_PLACEHOLDER",
    settings: "SETTINGS_SLOT_PLACEHOLDER",
  },
};

if (window.APP_BRAND && window.APP_BRAND.appName) {
  document.title = window.APP_BRAND.appName;
}