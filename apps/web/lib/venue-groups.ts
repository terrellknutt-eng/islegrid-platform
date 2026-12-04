// Organize venues for pickers: 3D venues first, then by parish (A–Z), then by name.

export interface GroupableVenue {
  venue_id: string;
  name: string;
  parish: string | null;
  community?: string | null;
  category: string;
  has_3d_exterior?: boolean;
}

export interface VenueGroup<T extends GroupableVenue> {
  label: string;
  venues: T[];
}

export const THREE_D_GROUP = 'With 3D view';
export const UNKNOWN_PARISH_GROUP = 'Parish not recorded';

const CATEGORY_LABELS: Record<string, string> = {
  bar: 'Bar',
  pub: 'Pub',
  nightclub: 'Nightclub',
  theatre: 'Theatre',
  event_venue: 'Event venue',
  stadium: 'Stadium',
};

export function categoryLabel(category: string): string {
  return (
    CATEGORY_LABELS[category] ??
    (category ? category.replace(/_/g, ' ') : 'Venue')
  );
}

const byName = (a: GroupableVenue, b: GroupableVenue) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

export function groupVenues<T extends GroupableVenue>(
  venues: readonly T[],
): VenueGroup<T>[] {
  const threeD = venues.filter((v) => v.has_3d_exterior).sort(byName);
  const byParish = new Map<string, T[]>();
  for (const venue of venues) {
    if (venue.has_3d_exterior) continue;
    const key = venue.parish?.trim() || UNKNOWN_PARISH_GROUP;
    byParish.set(key, [...(byParish.get(key) ?? []), venue]);
  }
  const parishes = [...byParish.keys()].sort((a, b) => {
    if (a === UNKNOWN_PARISH_GROUP) return 1;
    if (b === UNKNOWN_PARISH_GROUP) return -1;
    return a.localeCompare(b, 'en');
  });
  const groups: VenueGroup<T>[] = [];
  if (threeD.length) groups.push({ label: THREE_D_GROUP, venues: threeD });
  for (const parish of parishes) {
    groups.push({
      label: parish,
      venues: (byParish.get(parish) ?? []).sort(byName),
    });
  }
  return groups;
}

/** "Name · Category", plus the parish for 3D venues (whose group isn't a parish). */
export function venueOptionLabel(venue: GroupableVenue): string {
  const parts = [venue.name, categoryLabel(venue.category)];
  if (venue.has_3d_exterior && venue.parish) parts.push(venue.parish);
  return parts.join(' · ');
}
