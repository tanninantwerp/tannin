import { V2Gate } from '@/components/v2/V2Gate';
import { ClosuresBody } from '@/components/ClosuresBody';

export default function Page() {
  return (
    <V2Gate needs={['tables']}>
      <ClosuresBody />
    </V2Gate>
  );
}
