"use client";

import { useEffect, useState } from "react";

const SHOPEE_URL = "https://s.shopee.com.my/4fxZzv2sl2";
const BANNER_IMAGE_URL = "https://i.ibb.co/nqwj37HY/Screenshot-2026-12-24-115544.jpg"; // Tukar ke URL ImgBB jika tidak simpan di folder public/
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
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(0, 0, 0, 0.5)", // Latar belakang gelap 50%
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        cursor: "pointer",
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 400,
        }}
      >
        {/* Butang X di penjuru kanan atas gambar */}
        <button
          type="button"
          aria-label="Tutup iklan"
          style={{
            position: "absolute",
            top: -14,
            right: -14,
            width: 34,
            height: 34,
            borderRadius: "9999px",
            border: "2px solid #ffffff",
            backgroundColor: "rgba(0, 0, 0, 0.8)",
            color: "#ffffff",
            fontSize: 20,
            fontWeight: 700,
            lineHeight: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.4)",
            zIndex: 10,
          }}
        >
          ×
        </button>

        {/* Gambar Banner */}
        <img
          src={BANNER_IMAGE_URL}
          alt="Flash Sale 12.12 Special Offer"
          style={{
            display: "block",
            width: "100%",
            height: "auto",
            borderRadius: 12,
            boxShadow: "0 20px 40px rgba(0, 0, 0, 0.5)",
          }}
        />
      </div>
    </div>
  );
}
