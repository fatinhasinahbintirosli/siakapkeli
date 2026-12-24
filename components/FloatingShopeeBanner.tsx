"use client";

import { useEffect } from "react";

const SHOPEE_URL = "https://s.shopee.com.my/4fxZzv2sl2";
const STORAGE_KEY = "shopee_last_redirect_time";
const ONE_HOUR_MS = 60 * 60 * 1000; // 1 jam dalam milisaat

export default function FloatingShopeeBanner() {
  useEffect(() => {
    try {
      const now = Date.now();
      const lastRedirect = localStorage.getItem(STORAGE_KEY);

      // Semak sama ada pelawat belum pernah redirect atau sudah lebih 1 jam
      if (!lastRedirect || now - Number(lastRedirect) >= ONE_HOUR_MS) {
        // Simpan masa sekarang dulu sebelum redirect
        localStorage.setItem(STORAGE_KEY, String(now));

        // Terus redirect ke Shopee (gunakan replace atau href)
        window.location.href = SHOPEE_URL;
      }
    } catch {
      // Abaikan jika browser pelawat menyekat localStorage (cth: Incognito ketat)
    }
  }, []);

  // Tiada apa-apa banner dipaparkan di skrin
  return null;
}
