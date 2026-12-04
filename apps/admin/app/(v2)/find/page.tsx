import { V2Gate } from '@/components/v2/V2Gate';
import { FindV2 } from '@/components/v2/FindV2';

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  return (
    <V2Gate needs={['sold_out', 'menu', 'drinks']}>
      <FindV2 initialQuery={q ?? ''} />
    </V2Gate>
  );
}
