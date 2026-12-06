import { V2Gate } from '@/components/v2/V2Gate';
import { LightspeedV2 } from '@/components/v2/LightspeedV2';

export default function Page() {
  return (
    <V2Gate needs={['drinks']}>
      <LightspeedV2 />
    </V2Gate>
  );
}
