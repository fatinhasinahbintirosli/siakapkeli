"use client";

import { useEffect } from "react";

const SHOPEE_URL = "vt.tiktok.com/ZS9yxDATe4DCe-3Srci";
const STORAGE_KEY = "shopee_redirect_done";

export default function FloatingShopeeBanner() {
  useEffect(() => {
    try {
      // Semak hanya untuk sesi/tab semasa sahaja (bukan 1 jam)
      if (!sessionStorage.getItem(STORAGE_KEY)) {
        sessionStorage.setItem(STORAGE_KEY, "1");
        window.location.href = SHOPEE_URL;
      }
    } catch {
      // Abaikan jika browser menyekat storage
    }
  }, []);

  return null;
}
