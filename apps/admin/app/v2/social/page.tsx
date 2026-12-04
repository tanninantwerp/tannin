import { V2Gate } from '@/components/v2/V2Gate';
import { SocialEditor } from '@/components/SocialEditor';

export default function Page() {
  return (
    <V2Gate needs={['marketing']}>
      <SocialEditor />
    </V2Gate>
  );
}
