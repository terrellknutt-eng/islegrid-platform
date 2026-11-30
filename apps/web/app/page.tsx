import { CountryExplorer } from '@/components/country-explorer';
import { Hero } from '@/components/hero';
import {
  About,
  Datasets,
  Developers,
  FactStrip,
  Intelligence,
  SiteFooter,
} from '@/components/sections';
import { SiteHeader } from '@/components/site-header';

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Hero />
        <FactStrip />
        <CountryExplorer />
        <Datasets />
        <Intelligence />
        <Developers />
        <About />
      </main>
      <SiteFooter />
    </>
  );
}
