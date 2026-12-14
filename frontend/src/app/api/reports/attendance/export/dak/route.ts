import { getServerSession } from "next-auth/next";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/authOptions";

const getBackendUrl = (): string => {
  const envApiUrl = process.env.BACKEND_URL?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim();
  return envApiUrl || "http://localhost:4000";
};

const PASSED_HEADERS = [
  "content-type",
  "content-disposition",
  "cache-control",
  "x-dak-sessions",
  "x-dak-participant-marks",
  "x-dak-leader-marks",
];

/** Forwards the DAK export to the backend with the session's token and streams the file back. */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const accessToken = session?.accessToken;

  if (!accessToken) {
    return new Response("Unauthorized", { status: 401 });
  }

  const form = await request.formData();
  const payloadRaw = form.get("payload");

  if (typeof payloadRaw !== "string" || !payloadRaw) {
    return new Response("Missing payload", { status: 400 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(payloadRaw);
  } catch {
    return new Response("Invalid payload JSON", { status: 400 });
  }

  const backendRes = await fetch(`${getBackendUrl()}/api/reports/attendance/export/dak`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const headers = new Headers();
  for (const name of PASSED_HEADERS) {
    const value = backendRes.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");

  return new Response(backendRes.body, {
    status: backendRes.status,
    headers,
  });
}
