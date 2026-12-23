import { V2Gate } from '@/components/v3/V2Gate';
import { VouchersScreen } from '@/components/VouchersScreen';

export default async function Page({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return (
    <V2Gate needs={['vouchers']}>
      <VouchersScreen initialCode={code ?? ''} look="v3" />
    </V2Gate>
  );
}
