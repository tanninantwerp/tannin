import { AuthGate } from '@/components/AuthGate';
import { ChangePin } from '@/components/ChangePin';

export const dynamic = 'force-dynamic';

/**
 * Change your own PIN. Open to everyone who is signed in, whatever their
 * permissions: it only ever touches the account doing the asking. Changing
 * somebody else's PIN stays on the People screen, behind `people`.
 */
export default function AccountPage() {
  return (
    <AuthGate>
      <ChangePin />
    </AuthGate>
  );
}
