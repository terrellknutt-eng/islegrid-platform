import { describe, expect, it } from 'vitest';
import {
  FICTIONAL_DEMO_VENUE,
  getVenueThemePalette,
  localMetersToWgs84,
  wgs84ToLocalMeters,
} from '@islegrid/maps';
import { validateVenueLayoutInput } from '@islegrid/sdk';

describe('3D Venue Mapping schema & projection (Step 16)', () => {
  it('provides a complete, clearly labeled fictional demonstration venue', () => {
    expect(FICTIONAL_DEMO_VENUE.isFictional).toBe(true);
    expect(FICTIONAL_DEMO_VENUE.dataKind).toBe('synthetic');
    expect(FICTIONAL_DEMO_VENUE.operatorApproval.approved).toBe(false);
    expect(FICTIONAL_DEMO_VENUE.zones.length).toBeGreaterThanOrEqual(4);
    expect(FICTIONAL_DEMO_VENUE.entrances.length).toBeGreaterThanOrEqual(2);
    expect(FICTIONAL_DEMO_VENUE.bathrooms.length).toBeGreaterThanOrEqual(2);
    expect(FICTIONAL_DEMO_VENUE.parking.length).toBeGreaterThanOrEqual(1);
    expect(FICTIONAL_DEMO_VENUE.emergencyExits.length).toBeGreaterThanOrEqual(
      2,
    );
    expect(FICTIONAL_DEMO_VENUE.accessibility.length).toBeGreaterThanOrEqual(2);
    expect(FICTIONAL_DEMO_VENUE.crowdDensity?.dataKind).toBe('synthetic');
  });

  it('validates the fictional demo venue and emits an operator-approval safety warning', () => {
    const result = validateVenueLayoutInput(FICTIONAL_DEMO_VENUE);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(
      result.warnings.some((w) => w.includes('not operator-approved')),
    ).toBe(true);
  });

  it('rejects fictional venues marked observed or operator-approved', () => {
    const invalid = {
      ...FICTIONAL_DEMO_VENUE,
      dataKind: 'observed' as const,
      operatorApproval: {
        ...FICTIONAL_DEMO_VENUE.operatorApproval,
        approved: true,
      },
    };
    const result = validateVenueLayoutInput(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('dataKind="synthetic"'))).toBe(
      true,
    );
    expect(
      result.errors.some((e) => e.includes('operatorApproval.approved=true')),
    ).toBe(true);
  });

  it('projects WGS84 coordinates to local metres and back accurately', () => {
    const origin = { longitude: -76.788, latitude: 17.964 };
    const localIn = { x: 42.5, z: -28.0 };
    const wgs = localMetersToWgs84(localIn, origin);
    const localOut = wgs84ToLocalMeters(wgs, origin);
    expect(Math.abs(localOut.x - localIn.x)).toBeLessThan(0.2);
    expect(Math.abs(localOut.z - localIn.z)).toBeLessThan(0.2);
  });

  it('exposes distinct palettes for ISLE GRID and JamaicaHub themes', () => {
    const isle = getVenueThemePalette('islegrid');
    const jh = getVenueThemePalette('jamaicahub');
    expect(isle.id).toBe('islegrid');
    expect(jh.id).toBe('jamaicahub');
    expect(isle.accentHex).not.toBe(jh.accentHex);
  });
});
