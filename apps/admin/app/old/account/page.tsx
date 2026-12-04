import { AuthGate } from '@/components/AuthGate';
import { ChangePin } from '@/components/ChangePin';

export const dynamic = 'force-dynamic';

// Open to everyone signed in, whatever their permissions: your own PIN is
// yours to change. Changing somebody else's stays on People.
export default function AccountPage() {
  return (
    <AuthGate>
      <ChangePin />
    </AuthGate>
  );
}
