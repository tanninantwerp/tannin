import { AuthGate } from '@/components/AuthGate';
import { ChangeLog } from '@/components/ChangeLog';

export const dynamic = 'force-dynamic';

// Only the logins named in is_log_viewer() (migration 0057) see the tile, and
// row-level security returns nothing to anyone else who opens this address.
export default function LogsPage() {
  return (
    <AuthGate>
      <ChangeLog />
    </AuthGate>
  );
}
