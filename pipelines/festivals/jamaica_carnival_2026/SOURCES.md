# Jamaica Carnival 2026: sources

Researched on 2026-12-01. Every row in `events.csv` and `closures.csv` cites its source URL.

## Sources

- [JCF public advisory, National Carnival 2026](https://jcf.gov.jm/public-advisory-national-carnival-2026/): J'ouvert on 11 April and Road March on 12 April.
- [Jamaica Observer, 10 April 2026](https://www.jamaicaobserver.com/2026/04/10/major-road-closures-announced-across-kingston-carnival/): road closures from 08:00. Xodus used Hope Road, Waterloo Road and Trafalgar Road to Lady Musgrave Road; Gen X closed Knutsford Boulevard between Dominica Drive and Oxford Road; Arthur Wint Drive was also listed.
- [Caribbean360](https://caribbean360.com/six-months-after-hurricane-melissa-jamaica-throws-a-carnival): bands started at the National Arena.
- [Jamaica Observer, 18 July 2026](https://www.jamaicaobserver.com/2026/07/18/campari-water-worl-back-july-26/): Campari Water Worl' at Mas Camp on 26 July 2026.

## Not available

These are not available, so they are left empty and are never estimated:

- **Turn-by-turn parade route:** none was published, so `routes.csv` has no rows. The closures are not a route.
- **Organizer ticket prices:** none were published with a currency.
- **Spending, revenue, attendance and crowd counts.**

## Update (2026-12-02)

- [JCF road closures advisory](https://jcf.gov.jm/public-advisory-carnival-road-closures-2026/): `closures.csv` now holds its 17 time-windowed segments for 12 April 2026. The advisory spells "Authur Wint"; the file normalizes this to the OSM name. It also names parade paths, which are recorded below as text and not mapped:
  - Xodus: Trafalgar Road, then Campari Boulevard, to Devon House.
  - Gen X: Hope Road easterly, then Trafalgar Road and Knutsford Boulevard, to Emancipation Park.
- Event listings, prices, times and venues come from:
  - [jamaica-carnival.com party schedule](https://jamaica-carnival.com/jamaica-carnival-events-2026-party-schedule/), the main source;
  - [globalcarnivalist fete list](https://globalcarnivalist.com/2026/02/03/fete-list-where-to-party-for-jamaica-carnival-2026/), used to cross-check times;
  - [streetsofjamaica](https://www.streetsofjamaica.com/jamaicacarnival), used to cross-check times.
- Where these sources disagree, the conflict is noted in the event's `notes`.
- [Visit Jamaica calendar](https://www.visitjamaica.com/carnival-in-jamaica/events-calendar/) states the 2027 Road March date: Sunday 4 April 2027.
- Venue coordinates are used only where a venue matched an OSM feature by name (20 of 50 events). Every other event is left unmapped.
- Prices are as listed by promoters, in the currency they published. They were not verified with ticket vendors.
- Fetched 2026-12-02 through a single read of each public page.
