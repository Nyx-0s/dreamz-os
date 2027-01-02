// Office geofence for self attendance (punch in / punch out).
// Employees can mark themselves present or check out only when their device location is
// within the office radius. Pure functions only, so the same check runs in the browser
// (for live feedback) and on the server (the authoritative check in the self-attendance API).

export const DEFAULT_OFFICE_LAT = 28.888387;
export const DEFAULT_OFFICE_LNG = 76.614520;
export const DEFAULT_OFFICE_RADIUS_M = 50; // metres around the office pin
// Phones (especially indoors) often report ±50-200 m on their first fix before GPS settles.
// Readings worse than this cannot be trusted; the browser keeps watching for a better fix first.
export const DEFAULT_MAX_ACCURACY_M = 250;
export const DEFAULT_ACCURACY_GRACE_M = 25; // small GPS error allowance added to the radius
export const DEFAULT_OFFICE_LABEL = 'Dreamz Power office, Rohtak';

const EARTH_RADIUS_M = 6371000;

export type GeoPoint = { lat: number; lng: number };

/** Office pin + radius shared with the browser (returned by GET /api/hrms/attendance/self). */
export type OfficeGeofence = {
  lat: number;
  lng: number;
  radiusM: number;
  label: string;
};

export type PunchLocation = {
  lat: number;
  lng: number;
  accuracy: number | null; // metres; null when the device did not report an accuracy
};

export type GeofenceCode = 'OK' | 'INVALID_LOCATION' | 'LOW_ACCURACY' | 'OUT_OF_RANGE';

export type GeofenceEvaluation = {
  allowed: boolean;
  code: GeofenceCode;
  distanceM: number | null; // straight-line distance to the office pin
  radiusM: number;
  accuracyM: number | null;
  allowedM: number; // radius + accuracy grace actually applied
  message: string;
};

type EnvLike = Record<string, string | undefined>;

function envNumber(env: EnvLike, key: string, fallback: number, min: number, max: number): number {
  const raw = (env[key] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

/**
 * Office pin used for the geofence. Defaults to the Dreamz Power office in Rohtak; each
 * value can be overridden without a code change through environment variables:
 *   ATTENDANCE_OFFICE_LAT, ATTENDANCE_OFFICE_LNG, ATTENDANCE_RADIUS_M, ATTENDANCE_OFFICE_LABEL
 * Invalid values fall back to the built-in defaults.
 */
export function officeGeofence(env: EnvLike = typeof process !== 'undefined' ? process.env : {}): OfficeGeofence {
  const label = (env.ATTENDANCE_OFFICE_LABEL ?? '').trim() || DEFAULT_OFFICE_LABEL;
  return {
    lat: envNumber(env, 'ATTENDANCE_OFFICE_LAT', DEFAULT_OFFICE_LAT, -90, 90),
    lng: envNumber(env, 'ATTENDANCE_OFFICE_LNG', DEFAULT_OFFICE_LNG, -180, 180),
    radiusM: envNumber(env, 'ATTENDANCE_RADIUS_M', DEFAULT_OFFICE_RADIUS_M, 1, 5000),
    label,
  };
}

/** Great-circle distance in metres between two latitude/longitude points (haversine). */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Validate raw input (request body, browser reading) into a PunchLocation, or null if unusable. */
export function normalisePunchLocation(input: unknown): PunchLocation | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const lat = toNumber(raw.lat);
  const lng = toNumber(raw.lng);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const accuracy = toNumber(raw.accuracy);
  if (accuracy !== null && accuracy < 0) return null;
  return { lat, lng, accuracy };
}

function aboutDistance(distanceM: number): string {
  if (distanceM < 1) return 'less than 1 m';
  return `about ${Math.round(distanceM)} m`;
}

/**
 * Decide whether a location reading allows a punch at the office. A small grace equal to
 * the reading's own accuracy (capped at DEFAULT_ACCURACY_GRACE_M) is added to the radius so
 * normal GPS drift does not block someone standing at the door. Very imprecise readings are
 * always rejected.
 */
export function evaluatePunchLocation(input: unknown, office: OfficeGeofence): GeofenceEvaluation {
  const radiusM = office.radiusM;
  const loc = normalisePunchLocation(input);
  if (!loc) {
    return {
      allowed: false,
      code: 'INVALID_LOCATION',
      distanceM: null,
      radiusM,
      accuracyM: null,
      allowedM: radiusM,
      message: 'Your location could not be read. Turn on location (GPS) for this device and try again.',
    };
  }

  const rawDistance = haversineMeters({ lat: office.lat, lng: office.lng }, { lat: loc.lat, lng: loc.lng });
  const distanceM = Math.round(rawDistance * 10) / 10;
  const accuracyM = loc.accuracy;
  const graceM = Math.min(accuracyM ?? 0, DEFAULT_ACCURACY_GRACE_M);
  const allowedM = Math.round((radiusM + graceM) * 10) / 10;

  if (accuracyM !== null && accuracyM > DEFAULT_MAX_ACCURACY_M) {
    return {
      allowed: false,
      code: 'LOW_ACCURACY',
      distanceM,
      radiusM,
      accuracyM,
      allowedM,
      message: `Your phone is still narrowing down your position (±${Math.round(accuracyM)} m) — that is too imprecise to confirm you are at the office. Wait a few seconds and press Refresh, or move near a window or step outside.`,
    };
  }

  if (rawDistance > allowedM) {
    return {
      allowed: false,
      code: 'OUT_OF_RANGE',
      distanceM,
      radiusM,
      accuracyM,
      allowedM,
      message: `You are ${aboutDistance(distanceM)} from ${office.label} — punch in/out is allowed only within ${radiusM} m of the office.`,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    distanceM,
    radiusM,
    accuracyM,
    allowedM,
    message: `Location confirmed: ${aboutDistance(distanceM)} from ${office.label} (within ${radiusM} m).`,
  };
}
