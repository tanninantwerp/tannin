import { V2Gate } from '@/components/v3/V2Gate';
import { TasteV2 } from '@/components/v3/TasteV2';

export default function Page() {
  return (
    <V2Gate needs={['taste', 'drinks']}>
      <TasteV2 />
    </V2Gate>
  );
}
