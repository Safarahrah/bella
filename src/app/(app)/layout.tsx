import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { planLabel } from '@/lib/stripe';
import { AppShell } from '@/components/AppShell';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const unread = await queryOne<{ n: string }>('SELECT count(*)::text AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  return (
    <AppShell
      user={{ id: user.id, name: user.name, email: user.email, role: user.role, plan: user.plan, planLabel: planLabel(user.plan) }}
      unread={Number(unread?.n || 0)}
    >
      {children}
    </AppShell>
  );
}
