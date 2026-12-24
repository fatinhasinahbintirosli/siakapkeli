import { Footer } from '@/components/Site';
import FloatingShopeeBanner from '@/components/FloatingShopeeBanner';

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Footer />
      <FloatingShopeeBanner />
    </>
  );
}
