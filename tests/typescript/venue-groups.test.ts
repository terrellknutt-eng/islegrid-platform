import { describe, expect, it } from 'vitest';
import {
  THREE_D_GROUP,
  UNKNOWN_PARISH_GROUP,
  groupVenues,
  venueOptionLabel,
} from '../../apps/web/lib/venue-groups';

const v = (
  venue_id: string,
  name: string,
  parish: string | null,
  has_3d_exterior = false,
) => ({ venue_id, name, parish, category: 'bar', has_3d_exterior });

describe('groupVenues', () => {
  it('puts 3D venues first, then parishes A–Z, unknown parish last', () => {
    const groups = groupVenues([
      v('1', 'Zeta', 'Saint Andrew'),
      v('2', 'alpha', 'Saint Andrew'),
      v('3', 'Hub', 'Kingston', true),
      v('4', 'Mystery', null),
      v('5', 'Beta', 'Clarendon'),
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      THREE_D_GROUP,
      'Clarendon',
      'Saint Andrew',
      UNKNOWN_PARISH_GROUP,
    ]);
    expect(groups[2].venues.map((x) => x.name)).toEqual(['alpha', 'Zeta']);
  });

  it('never drops a venue', () => {
    const input = [v('1', 'A', 'Kingston', true), v('2', 'B', null)];
    const total = groupVenues(input).reduce((n, g) => n + g.venues.length, 0);
    expect(total).toBe(input.length);
  });
});

describe('venueOptionLabel', () => {
  it('shows category, and parish only for 3D venues', () => {
    expect(venueOptionLabel(v('1', 'Rum Bar', 'Portland'))).toBe(
      'Rum Bar · Bar',
    );
    expect(venueOptionLabel(v('2', 'Hub', 'Kingston', true))).toBe(
      'Hub · Bar · Kingston',
    );
  });
});
