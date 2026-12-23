import { V2Gate } from '@/components/v2/V2Gate';
import { TextsEditor } from '@/components/TextsEditor';

export default function Page() {
  return (
    <V2Gate needs={['marketing']}>
      <TextsEditor />
    </V2Gate>
  );
}
