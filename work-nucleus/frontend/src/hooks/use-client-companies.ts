"use client";

import { useCallback, useEffect, useState } from "react";
import { listClientCompanies, type ClientCompany } from "@/lib/client-companies-api";

/** A client or agency, either from the full list or from the mandate it is linked to. */
export type EmployerRecord = Pick<ClientCompany, "id" | "kind" | "name"> &
  Partial<ClientCompany>;

export type ClientCompaniesStatus = "idle" | "loading" | "ready" | "error";

/**
 * The org's client companies and partner agencies, including inactive ones so a mandate
 * that already uses one still shows its real name. Loads once `enabled` becomes true.
 */
export function useClientCompanies(enabled: boolean) {
  const [records, setRecords] = useState<EmployerRecord[]>([]);
  const [status, setStatus] = useState<ClientCompaniesStatus>("idle");

  const reload = useCallback(async () => {
    setStatus("loading");
    try {
      const res = await fetch("/api/auth/token");
      const { accessToken } = await res.json();
      const list = await listClientCompanies(accessToken, { includeInactive: true });
      setRecords((prev) => [
        ...list,
        ...prev.filter((known) => !list.some((item) => item.id === known.id)),
      ]);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  /** Adds records known from elsewhere, such as a loaded mandate, without replacing any. */
  const addRecords = useCallback((items: Array<EmployerRecord | null | undefined>) => {
    setRecords((prev) => [
      ...prev,
      ...items.filter(
        (item): item is EmployerRecord =>
          Boolean(item) && !prev.some((known) => known.id === item!.id),
      ),
    ]);
  }, []);

  /** Puts a record that was just created or changed in the list. */
  const saveRecord = useCallback((record: EmployerRecord) => {
    setRecords((prev) =>
      prev.some((known) => known.id === record.id)
        ? prev.map((known) => (known.id === record.id ? { ...known, ...record } : known))
        : [...prev, record],
    );
  }, []);

  useEffect(() => {
    if (enabled && status === "idle") void reload();
  }, [enabled, status, reload]);

  return { records, status, reload, addRecords, saveRecord };
}
