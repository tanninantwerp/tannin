import { V2Gate } from '@/components/v2/V2Gate';
import { BarV2 } from '@/components/v2/BarV2';

export default function Page() {
  return (
    <V2Gate needs={['drinks', 'sold_out']}>
      <BarV2 />
    </V2Gate>
  );
}
