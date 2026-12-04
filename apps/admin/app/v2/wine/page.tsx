import { V2Gate } from '@/components/v2/V2Gate';
import { WineV2 } from '@/components/v2/WineV2';

export default function Page() {
  return (
    <V2Gate needs={['drinks', 'sold_out']}>
      <WineV2 />
    </V2Gate>
  );
}
