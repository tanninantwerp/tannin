import { V2Gate } from '@/components/v2/V2Gate';
import { EventsEditor } from '@/components/EventsEditor';

export default function Page() {
  return (
    <V2Gate needs={['marketing']}>
      <EventsEditor />
    </V2Gate>
  );
}
