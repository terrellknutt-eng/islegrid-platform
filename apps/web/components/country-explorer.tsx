import Link from 'next/link';
import { CountryExplorerWorkspace } from './explorer/country-explorer-workspace';
import { SectionHeading } from './section-heading';

export function CountryExplorer() {
  return (
    <section id="explore" className="scroll-mt-16 bg-black text-white">
      <div className="container-page section-pad border-t border-white/12">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1">
            <SectionHeading
              index="01"
              label="Country explorer"
              title="Nine Caribbean markets, one consistent spatial foundation."
              body="Select any country to inspect licensed Natural Earth 1:10m boundaries, geographic coverage, dataset categories and market status. Jamaica is the initial active market."
            />
          </div>
          <div className="lg:pb-1">
            <Link href="/explore" className="btn btn-outline-dark">
              Open full explorer
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>

        <div className="mt-14 lg:mt-20">
          <CountryExplorerWorkspace initialCountryId="JAM" />
        </div>
      </div>
    </section>
  );
}
