"use strict";
(() => {
  try {
    const stored = localStorage.getItem("shinpoku-theme");
    let preference = "system";
    if (stored === "light" || stored === "dark") {
      preference = stored;
    }
    let resolved = preference;
    if (preference === "system") {
      resolved = matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.content = resolved === "dark" ? "#0A0D12" : "#F5F6FA";
    }
  } catch {
    // localStorage bisa diblokir; biarkan default gelap.
  }
})();
