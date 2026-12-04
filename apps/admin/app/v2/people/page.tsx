import { V2Gate } from '@/components/v2/V2Gate';
import { StaffEditor } from '@/components/StaffEditor';

export default function Page() {
  return (
    <V2Gate needs={['people']}>
      <StaffEditor title="People" />
    </V2Gate>
  );
}
