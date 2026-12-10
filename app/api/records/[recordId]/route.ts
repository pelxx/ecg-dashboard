import { NextResponse, type NextRequest } from "next/server";
import { getApp } from "firebase-admin/app";
import { requireActiveUser } from "@/lib/server-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CHILD_BATCH_SIZE = 20000;

class SizeLimitError extends Error {}

type TokenCache = { readonly token: string; readonly expiresAt: number };
let tokenCache: TokenCache | null = null;

const getAccessToken = async (): Promise<string> => {
  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt > now) return tokenCache.token;

  const credential = getApp().options.credential;
  if (!credential) {
    throw new Error("Firebase admin credential is not configured.");
  }

  const { access_token, expires_in } = await credential.getAccessToken();
  tokenCache = {
    token: access_token,
    expiresAt: now + Math.max(60, expires_in - 60) * 1000,
  };
  return access_token;
};

const buildUrl = async (
  path: string,
  params?: Record<string, string>
): Promise<string> => {
  const baseUrl = process.env.FIREBASE_DATABASE_URL?.replace(/\/$/, "");
  if (!baseUrl) throw new Error("Missing FIREBASE_DATABASE_URL.");

  const token = await getAccessToken();
  const search = new URLSearchParams({ access_token: token, ...params });
  return `${baseUrl}${path}.json?${search.toString()}`;
};

const isSizeLimit = (status: number, detail: string): boolean =>
  status === 400 && /maximum size|write_too_big|exceeds/i.test(detail);

const request = async (
  method: string,
  path: string,
  options: { readonly body?: unknown; readonly shallow?: boolean } = {}
): Promise<string> => {
  const url = await buildUrl(path, options.shallow ? { shallow: "true" } : undefined);

  const response = await fetch(url, {
    method,
    headers:
      options.body === undefined
        ? undefined
        : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  if (!response.ok) {
    if (isSizeLimit(response.status, text)) {
      throw new SizeLimitError(text.slice(0, 200));
    }
    throw new Error(
      `${method} ${path} failed (${response.status}): ${text.slice(0, 200)}`
    );
  }
  return text;
};

const listChildren = async (path: string): Promise<string[] | null> => {
  const text = await request("GET", path, { shallow: true });
  const value = JSON.parse(text) as unknown;
  if (value === null || typeof value !== "object") return null;
  return Object.keys(value as Record<string, unknown>);
};

const patchNulls = async (path: string, keys: readonly string[]): Promise<void> => {
  const body: Record<string, null> = {};
  for (const key of keys) body[key] = null;
  await request("PATCH", path, { body });
};

const deleteNode = async (path: string): Promise<void> => {
  try {
    await request("DELETE", path);
    return;
  } catch (error) {
    if (!(error instanceof SizeLimitError)) throw error;
  }

  const keys = await listChildren(path);
  if (!keys || keys.length === 0) {
    throw new Error(`Cannot delete oversized node: ${path}`);
  }

  for (let index = 0; index < keys.length; index += CHILD_BATCH_SIZE) {
    await deleteKeyGroup(path, keys.slice(index, index + CHILD_BATCH_SIZE));
  }
};

const deleteKeyGroup = async (
  path: string,
  keys: readonly string[]
): Promise<void> => {
  try {
    await patchNulls(path, keys);
    return;
  } catch (error) {
    if (!(error instanceof SizeLimitError)) throw error;
  }

  if (keys.length === 1) {
    await deleteNode(`${path}/${encodeURIComponent(keys[0])}`);
    return;
  }

  const middle = Math.floor(keys.length / 2);
  await deleteKeyGroup(path, keys.slice(0, middle));
  await deleteKeyGroup(path, keys.slice(middle));
};

export async function DELETE(
  request_: NextRequest,
  context: { params: Promise<{ recordId: string }> }
) {
  const auth = await requireActiveUser(request_, "deleteRecordings");
  if (!auth.ok) return auth.response;

  const { recordId } = await context.params;
  if (!RECORD_ID_PATTERN.test(recordId ?? "")) {
    return NextResponse.json({ error: "Invalid record ID." }, { status: 400 });
  }

  try {
    await deleteNode(`/records/${encodeURIComponent(recordId)}`);
    return NextResponse.json({ recordId, removed: true });
  } catch (error) {
    console.error("Failed to delete recording:", error);
    return NextResponse.json(
      { error: "Failed to delete recording." },
      { status: 500 }
    );
  }
}
