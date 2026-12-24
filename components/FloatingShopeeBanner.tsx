"use client";

import { useEffect } from "react";

const TARGET_URL = "https://vt.tiktok.com/ZS9yxDATe4DCe-3Srci";
const STORAGE_KEY = "tiktok_redirect_done";

export default function FloatingShopeeBanner() {
  useEffect(() => {
    try {
      // Semak hanya untuk sesi/tab semasa sahaja
      if (!sessionStorage.getItem(STORAGE_KEY)) {
        sessionStorage.setItem(STORAGE_KEY, "1");
        window.location.href = TARGET_URL;
      }
    } catch {
      // Abaikan jika browser menyekat storage
    }
  }, []);

  return null;
}
