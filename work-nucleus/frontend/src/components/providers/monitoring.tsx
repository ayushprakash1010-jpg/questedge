"use client";

import { useEffect } from "react";
import { startMonitoring } from "@/lib/monitoring/report-error";

/** Starts error reports once the page is ready. */
export function Monitoring() {
  useEffect(startMonitoring, []);
  return null;
}
