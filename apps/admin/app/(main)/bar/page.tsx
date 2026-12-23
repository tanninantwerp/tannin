import { V2Gate } from '@/components/v3/V2Gate';
import { BarV2 } from '@/components/v3/BarV2';

export default function Page() {
  return (
    <V2Gate needs={['drinks', 'sold_out']}>
      <BarV2 />
    </V2Gate>
  );
}
