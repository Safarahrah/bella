import { requireProPage } from '@/lib/plan-page';

export const dynamic = 'force-dynamic';

export default async function ScanLayout({ children }: { children: React.ReactNode }) {
  await requireProPage();
  return <>{children}</>;
}
