import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCURACY_GRACE_M, DEFAULT_MAX_ACCURACY_M, DEFAULT_OFFICE_LAT, DEFAULT_OFFICE_LNG,
  DEFAULT_OFFICE_RADIUS_M, evaluatePunchLocation, haversineMeters, normalisePunchLocation, officeGeofence,
  type OfficeGeofence,
} from './attendance-geo';

const OFFICE: OfficeGeofence = { lat: DEFAULT_OFFICE_LAT, lng: DEFAULT_OFFICE_LNG, radiusM: DEFAULT_OFFICE_RADIUS_M, label: 'Dreamz Power office, Rohtak' };

// Points due north of the office pin: one degree of latitude is ~111.195 km.
function north(metres: number, accuracy: number | null = 5) {
  return { lat: OFFICE.lat + metres / 111195, lng: OFFICE.lng, accuracy };
}

describe('officeGeofence', () => {
  it('uses the Dreamz Power office pin and a 50 m radius by default', () => {
    const g = officeGeofence({});
    expect(g.lat).toBe(28.888387);
    expect(g.lng).toBe(76.61452);
    expect(g.radiusM).toBe(50);
    expect(g.label).toBe('Dreamz Power office, Rohtak');
  });

  it('can be overridden through environment variables', () => {
    const g = officeGeofence({
      ATTENDANCE_OFFICE_LAT: '28.9', ATTENDANCE_OFFICE_LNG: '76.7',
      ATTENDANCE_RADIUS_M: '20', ATTENDANCE_OFFICE_LABEL: 'Branch office',
    });
    expect(g).toEqual({ lat: 28.9, lng: 76.7, radiusM: 20, label: 'Branch office' });
  });

  it('ignores invalid environment values and keeps the defaults', () => {
    const g = officeGeofence({ ATTENDANCE_OFFICE_LAT: 'abc', ATTENDANCE_OFFICE_LNG: '999', ATTENDANCE_RADIUS_M: '-4', ATTENDANCE_OFFICE_LABEL: '   ' });
    expect(g).toEqual(OFFICE);
  });
});

describe('haversineMeters', () => {
  it('returns 0 for the same point', () => {
    expect(haversineMeters(OFFICE, OFFICE)).toBe(0);
  });

  it('measures ~111.2 km for one degree of latitude', () => {
    const d = haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(d).toBeGreaterThan(111100);
    expect(d).toBeLessThan(111300);
  });

  it('matches a known short distance (about 100 m)', () => {
    expect(haversineMeters(OFFICE, north(100))).toBeCloseTo(100, 1);
  });
});

describe('normalisePunchLocation', () => {
  it('accepts valid coordinates with or without accuracy', () => {
    expect(normalisePunchLocation({ lat: 28.888387, lng: 76.61452, accuracy: 8 })).toEqual({ lat: 28.888387, lng: 76.61452, accuracy: 8 });
    expect(normalisePunchLocation({ lat: 28.888387, lng: 76.61452 })).toEqual({ lat: 28.888387, lng: 76.61452, accuracy: null });
  });

  it('rejects missing, non-numeric or out-of-range coordinates', () => {
    expect(normalisePunchLocation(null)).toBeNull();
    expect(normalisePunchLocation({})).toBeNull();
    expect(normalisePunchLocation({ lat: 'x', lng: 76.6 })).toBeNull();
    expect(normalisePunchLocation({ lat: 91, lng: 76.6 })).toBeNull();
    expect(normalisePunchLocation({ lat: 28.8, lng: 181 })).toBeNull();
    expect(normalisePunchLocation({ lat: 28.8, lng: 76.6, accuracy: -1 })).toBeNull();
  });
});

describe('evaluatePunchLocation', () => {
  it('allows a punch at the office pin', () => {
    const e = evaluatePunchLocation({ lat: OFFICE.lat, lng: OFFICE.lng, accuracy: 6 }, OFFICE);
    expect(e.allowed).toBe(true);
    expect(e.code).toBe('OK');
    expect(e.distanceM).toBe(0);
    expect(e.message).toMatch(/Location confirmed/);
  });

  it('allows a punch 30 m away (inside 50 m)', () => {
    const e = evaluatePunchLocation(north(30), OFFICE);
    expect(e.allowed).toBe(true);
    expect(e.distanceM).toBeGreaterThan(29);
    expect(e.distanceM).toBeLessThan(31);
  });

  it('rejects a punch about 100 m away even with a good accuracy reading', () => {
    const e = evaluatePunchLocation(north(100, 5), OFFICE);
    expect(e.allowed).toBe(false);
    expect(e.code).toBe('OUT_OF_RANGE');
    expect(e.message).toContain('only within 50 m');
    expect(e.message).toContain('about 100 m');
  });

  it('adds a small accuracy grace (capped) so GPS drift at the door does not block a punch', () => {
    // 60 m away with ±10 m accuracy: allowed limit is 50 + 10 = 60 m.
    expect(evaluatePunchLocation(north(58, 10), OFFICE).allowed).toBe(true);
    // 60 m away with ±5 m accuracy: allowed limit is 55 m, so rejected.
    expect(evaluatePunchLocation(north(60, 5), OFFICE).code).toBe('OUT_OF_RANGE');
    // Grace is capped at DEFAULT_ACCURACY_GRACE_M, so ±40 m does not extend the fence by 40 m.
    const e = evaluatePunchLocation(north(90, 40), OFFICE);
    expect(e.allowed).toBe(false);
    expect(e.allowedM).toBe(50 + DEFAULT_ACCURACY_GRACE_M);
  });

  it('treats a missing accuracy as zero grace (must be strictly inside the radius)', () => {
    expect(evaluatePunchLocation(north(45, null), OFFICE).allowed).toBe(true);
    expect(evaluatePunchLocation(north(52, null), OFFICE).allowed).toBe(false);
  });

  it('rejects very imprecise readings even when close to the office', () => {
    const e = evaluatePunchLocation({ lat: OFFICE.lat, lng: OFFICE.lng, accuracy: DEFAULT_MAX_ACCURACY_M + 20 }, OFFICE);
    expect(e.allowed).toBe(false);
    expect(e.code).toBe('LOW_ACCURACY');
    expect(e.message).toContain('too imprecise');
    expect(e.message).toContain('Refresh');
  });

  it('tolerates an indoor phone fix up to ±250 m when the reading is at the office', () => {
    // Phones indoors often start at ±100-200 m before GPS settles; standing at the pin must not be blocked.
    expect(DEFAULT_MAX_ACCURACY_M).toBe(250);
    expect(evaluatePunchLocation({ lat: OFFICE.lat, lng: OFFICE.lng, accuracy: 120 }, OFFICE).allowed).toBe(true);
    expect(evaluatePunchLocation({ lat: OFFICE.lat, lng: OFFICE.lng, accuracy: 250 }, OFFICE).allowed).toBe(true);
    // A coarse reading that places the phone 300 m away is still rejected as out of range (not low accuracy).
    expect(evaluatePunchLocation(north(300, 120), OFFICE).code).toBe('OUT_OF_RANGE');
  });

  it('rejects missing or invalid locations with a helpful message', () => {
    for (const bad of [undefined, null, {}, { lat: 'nope', lng: 76.6 }]) {
      const e = evaluatePunchLocation(bad, OFFICE);
      expect(e.allowed).toBe(false);
      expect(e.code).toBe('INVALID_LOCATION');
      expect(e.distanceM).toBeNull();
    }
  });

  it('honours a custom radius and label', () => {
    const office = { ...OFFICE, radiusM: 20, label: 'Branch office' };
    expect(evaluatePunchLocation(north(15, 0), office).allowed).toBe(true);
    const far = evaluatePunchLocation(north(30, 0), office);
    expect(far.allowed).toBe(false);
    expect(far.message).toContain('Branch office');
    expect(far.message).toContain('within 20 m');
  });
});
