"use client";

import { useEffect, useState } from "react";

const SHOPEE_URL = "https://s.shopee.com.my/4fxZzv2sl2";
const STORAGE_KEY = "shopee_floating_banner_dismissed";

export default function FloatingShopeeBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Semak sama ada pengguna sudah klik / kembali dari Shopee dalam sesi ini
    const alreadyDismissed = sessionStorage.getItem(STORAGE_KEY) === "1";
    if (!alreadyDismissed) {
      setVisible(true);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;

    const handleGlobalClick = () => {
      // Tandakan sudah dibuka supaya bila user tekan Back, banner terus hilang
      sessionStorage.setItem(STORAGE_KEY, "1");
      setVisible(false);

      // Redirect ke link Shopee (app Shopee akan auto-open di telefon)
      window.location.href = SHOPEE_URL;
    };

    // Guna capture phase supaya ia trigger bila tekan di mana-mana skrin
    window.addEventListener("click", handleGlobalClick, { once: true, capture: true });

    return () => {
      window.removeEventListener("click", handleGlobalClick, { capture: true });
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 9999,
        width: "calc(100% - 24px)",
        maxWidth: 480,
        background: "linear-gradient(135deg, #ee4d2d 0%, #ff7337 100%)",
        color: "#ffffff",
        borderRadius: 12,
        padding: "12px 16px",
        boxShadow: "0 10px 25px rgba(0,0,0,0.25)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        cursor: "pointer",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 11, opacity: 0.9, fontWeight: 600, letterSpacing: 0.3 }}>
          IKLAN • PROMOSI SHOPEE
        </span>
        <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3 }}>
          Tawaran Istimewa Hari Ini! Tekan untuk lihat promosi
        </span>
      </div>

      <button
        type="button"
        aria-label="Tutup iklan"
        style={{
          flexShrink: 0,
          width: 28,
          height: 28,
          borderRadius: "9999px",
          border: "none",
          background: "rgba(0,0,0,0.25)",
          color: "#ffffff",
          fontSize: 16,
          fontWeight: 700,
          lineHeight: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
        }}
      >
        ×
      </button>
    </div>
  );
}
