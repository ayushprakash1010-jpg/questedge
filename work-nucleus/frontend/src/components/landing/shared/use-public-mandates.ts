"use client";

import { useEffect, useState } from "react";
import {
  getCurrencySymbol,
  publicDiscoverMandates,
  type Mandate,
} from "@/lib/marketplace-api";

function formatCompactMoney(amount: number, currency?: string | null): string {
  const symbol = getCurrencySymbol(currency);
  const code = (currency || "INR").toUpperCase();

  if (code === "INR" && amount >= 100000) {
    const lakhs = amount / 100000;
    const formatted = Number.isInteger(lakhs) ? String(lakhs) : lakhs.toFixed(1);
    return `${symbol}${formatted}L`;
  }
  if (code !== "INR" && amount >= 1000) {
    const thousands = amount / 1000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toFixed(1);
    return `${symbol}${formatted}k`;
  }
  return `${symbol}${amount.toLocaleString("en-IN")}`;
}

export function formatCompensationRange(
  min?: number | null,
  max?: number | null,
  currency?: string | null,
): string | null {
  const minVal = min != null ? Number(min) : 0;
  const maxVal = max != null ? Number(max) : 0;
  if (minVal > 0 && maxVal > 0) {
    return `${formatCompactMoney(minVal, currency)}–${formatCompactMoney(maxVal, currency)}`;
  }
  if (minVal > 0) return `From ${formatCompactMoney(minVal, currency)}`;
  if (maxVal > 0) return `Up to ${formatCompactMoney(maxVal, currency)}`;
  return null;
}

export function usePublicMandatesPreview(limit = 3) {
  const [mandates, setMandates] = useState<Mandate[]>([]);

  useEffect(() => {
    let active = true;
    publicDiscoverMandates({ limit })
      .then((res) => {
        if (active && Array.isArray(res?.data) && res.data.length > 0) {
          setMandates(res.data.slice(0, limit));
        }
      })
      .catch(() => {
        // Keep illustrative Example cards visible when backend is unreachable or unseeded.
      });
    return () => {
      active = false;
    };
  }, [limit]);

  return mandates;
}
