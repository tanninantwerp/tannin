import { V2Gate } from '@/components/v3/V2Gate';
import { ScanBottles } from '@/components/v3/ScanBottles';

export default function Page() {
  return (
    <V2Gate needs={['drinks']}>
      <ScanBottles />
    </V2Gate>
  );
}
