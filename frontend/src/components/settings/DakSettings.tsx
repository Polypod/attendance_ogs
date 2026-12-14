"use client";

import { FormEvent, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

// Values that are the same for every activity in the DAK file (Digitalt
// Aktivitetskort, Sveriges Föreningssystem, version 2.2) used for LOK-stöd.

export const DAK_SESSION_TYPES = [
  { value: "Traening", label: "Träning" },
  { value: "Match", label: "Match" },
  { value: "Moete", label: "Möte" },
  { value: "Oevrigt", label: "Övrigt" },
] as const;

type DakSessionType = (typeof DAK_SESSION_TYPES)[number]["value"];

export type DakSettingsValues = {
  municipality_code: string;
  organisation_number: string;
  association_id: string;
  association_name: string;
  activity: string;
  venue: string;
  session_type: DakSessionType;
  team_sport: boolean;
};

type RequiredField = "municipality_code" | "association_id" | "activity" | "venue";

type DakSettingsView = DakSettingsValues & {
  complete: boolean;
  missing: RequiredField[];
  updated_at: string | null;
  updated_by: string | null;
};

type ApiResponse<T> = { success: boolean; data?: T; message?: string; error?: string };

const EMPTY_VALUES: DakSettingsValues = {
  municipality_code: "",
  organisation_number: "",
  association_id: "",
  association_name: "",
  activity: "",
  venue: "",
  session_type: "Traening",
  team_sport: false,
};

const FIELD_LABELS: Record<RequiredField, string> = {
  municipality_code: "Kommunkod",
  association_id: "Förenings-id",
  activity: "Aktivitet",
  venue: "Lokal",
};

/** NNNNNN-NNNN for display; the backend stores the ten digits. */
const formatOrganisationNumber = (value: string): string =>
  /^\d{10}$/.test(value) ? `${value.slice(0, 6)}-${value.slice(6)}` : value;

/**
 * The api wrapper throws "HTTP 400 [requestId=…]: {json}". Show the backend's
 * validation details rather than the raw text.
 */
export function messageForDakError(error: unknown): string {
  if (!(error instanceof Error)) return "Något gick fel";
  const jsonStart = error.message.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const body = JSON.parse(error.message.slice(jsonStart)) as {
        message?: string;
        details?: string[];
      };
      if (Array.isArray(body.details) && body.details.length > 0) return body.details.join(" ");
      if (body.message) return body.message;
    } catch {
      // Not JSON: fall through to the plain message.
    }
  }
  return error.message;
}

const toValues = (view: DakSettingsView): DakSettingsValues => ({
  municipality_code: view.municipality_code ?? "",
  organisation_number: formatOrganisationNumber(view.organisation_number ?? ""),
  association_id: view.association_id ?? "",
  association_name: view.association_name ?? "",
  activity: view.activity ?? "",
  venue: view.venue ?? "",
  session_type: view.session_type ?? "Traening",
  team_sport: Boolean(view.team_sport),
});

export default function DakSettings() {
  const { status } = useSession();
  const [values, setValues] = useState<DakSettingsValues>(EMPTY_VALUES);
  const [view, setView] = useState<DakSettingsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;

    (async () => {
      try {
        const response = (await api.get("/api/dak-settings")) as ApiResponse<DakSettingsView>;
        if (!response.success || !response.data) {
          throw new Error(response.error || response.message || "Kunde inte hämta DAK-inställningarna");
        }
        if (!cancelled) {
          setView(response.data);
          setValues(toValues(response.data));
        }
      } catch (nextError: unknown) {
        if (!cancelled) setError(messageForDakError(nextError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status]);

  const update = <K extends keyof DakSettingsValues>(field: K, value: DakSettingsValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setSaved(false);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = (await api.put("/api/dak-settings", values)) as ApiResponse<DakSettingsView>;
      if (!response.success || !response.data) {
        throw new Error(response.error || response.message || "Kunde inte spara DAK-inställningarna");
      }
      setView(response.data);
      setValues(toValues(response.data));
      setSaved(true);
    } catch (nextError: unknown) {
      setError(messageForDakError(nextError));
    } finally {
      setSaving(false);
    }
  };

  const missing = view?.missing ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>DAK-export (LOK-stöd)</CardTitle>
        <CardDescription>
          Uppgifter som är desamma för alla aktiviteter i DAK-filen (Digitalt Aktivitetskort, version 2.2)
          som skickas in för LOK-stöd. Deltagarnas personnummer anges under Students.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Hämtar DAK-inställningar...</p>
        ) : (
          <form onSubmit={save} className="space-y-6" aria-label="DAK-inställningar">
            {view && !view.complete && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                Saknas för att kunna skapa en DAK-fil: {missing.map((field) => FIELD_LABELS[field]).join(", ")}.
              </p>
            )}

            <fieldset className="space-y-4">
              <legend className="font-semibold">Kommun och förening</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="dak-municipality" className="mb-1 block text-sm font-medium">
                    Kommunkod *
                  </label>
                  <Input
                    id="dak-municipality"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="t.ex. 0126"
                    value={values.municipality_code}
                    onChange={(e) => update("municipality_code", e.target.value)}
                    aria-describedby="dak-municipality-help"
                  />
                  <p id="dak-municipality-help" className="mt-1 text-xs text-muted-foreground">
                    Kommunens fyrsiffriga kommunkod (kommunID), t.ex. 0126 för Huddinge.
                  </p>
                </div>
                <div>
                  <label htmlFor="dak-organisation-number" className="mb-1 block text-sm font-medium">
                    Organisationsnummer
                  </label>
                  <Input
                    id="dak-organisation-number"
                    inputMode="numeric"
                    maxLength={11}
                    placeholder="NNNNNN-NNNN"
                    value={values.organisation_number}
                    onChange={(e) => update("organisation_number", e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="dak-association-id" className="mb-1 block text-sm font-medium">
                    Förenings-id *
                  </label>
                  <Input
                    id="dak-association-id"
                    maxLength={50}
                    value={values.association_id}
                    onChange={(e) => update("association_id", e.target.value)}
                    aria-describedby="dak-association-id-help"
                  />
                  <p id="dak-association-id-help" className="mt-1 text-xs text-muted-foreground">
                    Föreningens unika id i det här systemet (foereningsID). Byt det inte efter första
                    exporten: bidragssystemet känner igen föreningen på det.
                  </p>
                </div>
                <div>
                  <label htmlFor="dak-association-name" className="mb-1 block text-sm font-medium">
                    Föreningens namn
                  </label>
                  <Input
                    id="dak-association-name"
                    maxLength={150}
                    value={values.association_name}
                    onChange={(e) => update("association_name", e.target.value)}
                  />
                </div>
              </div>
            </fieldset>

            <fieldset className="space-y-4">
              <legend className="font-semibold">Aktiviteter</legend>
              <p className="text-sm text-muted-foreground">
                Används för alla närvarokort och sammankomster i exporten.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="dak-activity" className="mb-1 block text-sm font-medium">
                    Aktivitet *
                  </label>
                  <Input
                    id="dak-activity"
                    maxLength={150}
                    placeholder="t.ex. Karate"
                    value={values.activity}
                    onChange={(e) => update("activity", e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="dak-venue" className="mb-1 block text-sm font-medium">
                    Lokal *
                  </label>
                  <Input
                    id="dak-venue"
                    maxLength={150}
                    placeholder="t.ex. Dojon, Storgatan 1"
                    value={values.venue}
                    onChange={(e) => update("venue", e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="dak-session-type" className="mb-1 block text-sm font-medium">
                    Typ av sammankomst *
                  </label>
                  <select
                    id="dak-session-type"
                    className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                    value={values.session_type}
                    onChange={(e) => update("session_type", e.target.value as DakSessionType)}
                  >
                    {DAK_SESSION_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-start gap-2 pt-6">
                  <input
                    id="dak-team-sport"
                    type="checkbox"
                    className="mt-1"
                    checked={values.team_sport}
                    onChange={(e) => update("team_sport", e.target.checked)}
                  />
                  <label htmlFor="dak-team-sport" className="text-sm">
                    <span className="font-medium">Lagidrott</span>
                    <span className="block text-xs text-muted-foreground">
                      Bara för kommuner vars regelverk räknar lagidrott särskilt.
                    </span>
                  </label>
                </div>
              </div>
            </fieldset>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {saved && (
              <p role="status" className="text-sm text-green-700">
                DAK-inställningarna är sparade.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving}>
                {saving ? "Sparar..." : "Spara"}
              </Button>
              {view?.updated_at && (
                <span className="text-xs text-muted-foreground">
                  Senast ändrad {new Date(view.updated_at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" })}
                  {view.updated_by ? ` av ${view.updated_by}` : ""}
                </span>
              )}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
