import type { Metadata } from 'next';
import { AdminConsole } from '@/components/admin/admin-console';
import { AppHeader } from '@/components/app-header';
import { SiteFooter } from '@/components/sections';

export const metadata: Metadata = {
  title: 'Internal Data Operations — ISLE GRID',
  description:
    'Role-based internal geospatial data management interface for ISLE GRID.',
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <AppHeader activeRoute="admin" badge="Internal" />

      <main id="main" className="container-page pb-24 pt-10 sm:pt-12">
        <div className="mb-8 border-b border-white/12 pb-6">
          <p className="eyebrow text-neutral-500">
            Internal data management · Role-based access control
          </p>
          <h1 className="mt-3 text-[clamp(1.85rem,4vw,3.25rem)] font-medium leading-[1.04] tracking-[-0.04em]">
            Venue verification, ingestion &amp; publishing.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-400">
            Manage venues and pin precision, ingest CSV/GeoJSON batches, review
            duplicates and source evidence, monitor data quality, and publish
            approved versions. All permissions are enforced by FastAPI.
          </p>
        </div>

        <AdminConsole />
      </main>

      <SiteFooter />
    </div>
  );
}
