import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { OrdersPanel } from '../OrdersPanel';

export default function OrdersPage() {
  const { online } = useAccount();
  const { role } = useAuth();
  return <>
    <PageHeader eyebrow="Execution" title="Orders" subtitle="Paper order blotter for this account. Market orders simulate immediate fills; limit GTC orders rest until matched, filled or cancelled." />
    <OrdersPanel online={online} role={role} />
  </>;
}
