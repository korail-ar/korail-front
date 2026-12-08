import { createHmac, timingSafeEqual } from 'node:crypto';

import type { NextRequest } from 'next/server';

const COOKIE = 'recognition_admin';
const MAX_AGE = 60 * 60 * 8;

function password() { return process.env.RECOGNITION_ADMIN_PASSWORD ?? ''; }

function sign(expires: number) {
  return createHmac('sha256', password()).update(String(expires)).digest('hex');
}

export function adminConfigured() { return password().length >= 16; }

export function validPassword(value: string) {
  const expected = Buffer.from(password());
  const supplied = Buffer.from(value);
  return adminConfigured() && expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export function sessionValue() {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  return `${expires}.${sign(expires)}`;
}

export function validSession(value: string | undefined) {
  if (!adminConfigured() || !value) return false;
  const [rawExpires, rawSignature] = value.split('.');
  const expires = Number(rawExpires);
  if (!Number.isSafeInteger(expires) || expires < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(expires));
  const supplied = Buffer.from(rawSignature ?? '');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export function isAdmin(request: NextRequest) {
  return validSession(request.cookies.get(COOKIE)?.value);
}

export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try { return new URL(origin).host === request.headers.get('host'); }
  catch { return false; }
}

export { COOKIE, MAX_AGE };
