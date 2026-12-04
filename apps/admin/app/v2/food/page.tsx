import { V2Gate } from '@/components/v2/V2Gate';
import { FoodV2 } from '@/components/v2/FoodV2';

export default function Page() {
  return (
    <V2Gate needs={['menu', 'sold_out']}>
      <FoodV2 />
    </V2Gate>
  );
}
