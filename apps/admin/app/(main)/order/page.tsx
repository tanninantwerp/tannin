import { V2Gate } from '@/components/v3/V2Gate';
import { OrderEditor } from '@/components/OrderEditor';

export default function Page() {
  return (
    <V2Gate needs={['menu', 'drinks']}>
      <OrderEditor v2 look="v3" />
    </V2Gate>
  );
}
