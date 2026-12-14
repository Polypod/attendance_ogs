"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { messageForDakError } from "@/components/settings/DakSettings";
import { api } from "@/lib/api";

type DakLeaderReason = "not_found" | "ambiguous" | "missing_personal_number";

export type DakExportSummary = {
  from: string;
  to: string;
  counts: {
    sessions: number;
    participantMarks: number;
    presentParticipantMarks: number;
    leaderMarks: number;
  };
  cards: number;
  participants: number;
  leaders: number;
  warnings: {
    participantsWithoutPersonalNumber: Array<{ studentId: string; name: string; sessions: number }>;
    leaders: Array<{ name: string; sessions: number; reason: DakLeaderReason }>;
    sessionsWithoutParticipants: number;
    sessionsNotHeld: number;
  };
  settings: { complete: boolean; missing: string[] };
};

type Props = {
  from: string;
  to: string;
  classIds: string[];
};

export const DAK_SETTING_LABELS: Record<string, string> = {
  municipality_code: "Kommunkod",
  association_id: "Förenings-ID",
  activity: "Aktivitet",
  venue: "Lokal",
};

const LEADER_REASONS: Record<DakLeaderReason, string> = {
  not_found: "finns inte bland eleverna",
  ambiguous: "flera elever har samma namn",
  missing_personal_number: "saknar personnummer",
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function buildDakExportPayload({ from, to, classIds }: Props) {
  return { from, to, ...(classIds.length > 0 ? { classIds } : {}) };
}

/** The file name from Content-Disposition, or a fallback built from the period. */
export function dakFilename(disposition: string | null, from: string, to: string): string {
  const match = disposition?.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? `dak-${from}-${to}.xml`;
}

/**
 * DAK export (LOK-stöd) for the period and classes chosen in the report
 * filters. The other filters (students, status, sessions) do not apply: the
 * file reports every recorded participant of each session.
 */
export function DakExportPanel({ from, to, classIds }: Props) {
  const [summary, setSummary] = useState<DakExportSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const classKey = classIds.join(",");

  // A preview belongs to one period and choice of classes.
  useEffect(() => {
    setSummary(null);
    setError(null);
  }, [from, to, classKey]);

  const payload = buildDakExportPayload({ from, to, classIds });

  const handlePreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = (await api.post("/api/reports/attendance/dak/preview", payload)) as {
        data: DakExportSummary;
      };
      setSummary(response.data);
    } catch (nextError) {
      setSummary(null);
      setError(messageForDakError(nextError));
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("payload", JSON.stringify(payload));
      const response = await fetch("/api/reports/attendance/export/dak", { method: "POST", body: form });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status}: ${text}`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = dakFilename(response.headers.get("content-disposition"), from, to);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (nextError) {
      setError(messageForDakError(nextError));
    } finally {
      setDownloading(false);
    }
  };

  const missingSettings = summary && !summary.settings.complete ? summary.settings.missing : [];
  const canDownload =
    summary !== null && summary.settings.complete && summary.counts.sessions > 0 && !downloading;
  const warnings = summary?.warnings;

  return (
    <section className="space-y-3 border-t pt-4" aria-labelledby="dak-export-heading">
      <div>
        <h3 id="dak-export-heading" className="text-sm font-semibold">
          DAK-export (LOK-stöd)
        </h3>
        <p className="text-xs text-muted-foreground">
          XML-fil enligt DAK 2.2 för perioden {from} – {to}
          {classIds.length > 0 ? `, ${plural(classIds.length, "vald klass", "valda klasser")}` : ", alla klasser"}.
          Övriga filter används inte. Filen innehåller personnummer.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={handlePreview} disabled={loading || !from || !to}>
          {loading ? "Kontrollerar…" : "Förhandsgranska"}
        </Button>
        <Button type="button" onClick={handleDownload} disabled={!canDownload}>
          {downloading ? "Skapar fil…" : "Ladda ner DAK-fil"}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {missingSettings.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          DAK-inställningarna saknar {missingSettings.map((key) => DAK_SETTING_LABELS[key] ?? key).join(", ")}.
          Fyll i dem under{" "}
          <Link href="/dashboard/settings" className="underline">
            Settings
          </Link>
          .
        </p>
      )}

      {summary && (
        <div className="space-y-2 text-sm" data-testid="dak-summary">
          <p>
            {plural(summary.counts.sessions, "sammankomst", "sammankomster")} på{" "}
            {plural(summary.cards, "närvarokort", "närvarokort")},{" "}
            {plural(summary.counts.participantMarks, "deltagartillfälle", "deltagartillfällen")} (varav{" "}
            {summary.counts.presentParticipantMarks} närvarande),{" "}
            {plural(summary.counts.leaderMarks, "ledartillfälle", "ledartillfällen")}.
          </p>
          {summary.counts.sessions === 0 && (
            <p className="text-muted-foreground">Det finns inga sammankomster att exportera för perioden.</p>
          )}

          {warnings && warnings.participantsWithoutPersonalNumber.length > 0 && (
            <div>
              <p className="font-medium">Saknar personnummer och utelämnas:</p>
              <ul className="list-disc pl-5 text-muted-foreground">
                {warnings.participantsWithoutPersonalNumber.map((w) => (
                  <li key={w.studentId}>
                    {w.name} ({plural(w.sessions, "tillfälle", "tillfällen")})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {warnings && warnings.leaders.length > 0 && (
            <div>
              <p className="font-medium">Instruktörer som inte kan anges som ledare:</p>
              <ul className="list-disc pl-5 text-muted-foreground">
                {warnings.leaders.map((w) => (
                  <li key={w.name}>
                    {w.name}: {LEADER_REASONS[w.reason]} ({plural(w.sessions, "tillfälle", "tillfällen")})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {warnings && warnings.sessionsWithoutParticipants > 0 && (
            <p className="text-muted-foreground">
              {plural(warnings.sessionsWithoutParticipants, "sammankomst", "sammankomster")} utan deltagare med
              personnummer utelämnas.
            </p>
          )}
          {warnings && warnings.sessionsNotHeld > 0 && (
            <p className="text-muted-foreground">
              {plural(warnings.sessionsNotHeld, "inställd sammankomst", "inställda sammankomster")} med registrerad
              närvaro utelämnas.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
