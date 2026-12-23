import { V2Gate } from '@/components/v2/V2Gate';
import { StockV2 } from '@/components/v2/StockV2';

export default function Page() {
  return (
    <V2Gate needs={['drinks']}>
      <StockV2 />
    </V2Gate>
  );
}
