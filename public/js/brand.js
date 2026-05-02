function resolveRealtimeBridgeUrl() {
  const globalValue = String(window.REALTIME_BRIDGE_URL || window.__APP_CONFIG?.realtimeBridgeUrl || "").trim();
  if (globalValue) return globalValue;

  const metaValue = String(document.querySelector('meta[name="realtime-bridge-url"]')?.content || "").trim();
  if (metaValue) return metaValue;

  const isLocalhost = ["localhost", "127.0.0.1"].includes(String(window.location.hostname || "").trim().toLowerCase());
  if (isLocalhost) return "http://localhost:4000";
  return "https://binder-gpwk.onrender.com";
}

window.APP_BRAND = {
  appName: "Mimix",
  tagline: "Your Digital Card Binder",
  supportEmail: "mimixsupport@gmail.com",
  realtimeUrl: resolveRealtimeBridgeUrl(),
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