import { V2Gate } from '@/components/v2/V2Gate';
import { PagesEditor } from '@/components/PagesEditor';

export default function Page() {
  return (
    <V2Gate needs={['marketing']}>
      <PagesEditor />
    </V2Gate>
  );
}
