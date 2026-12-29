import { PageHeader } from '../components/PageHeader';
import { useAccount } from '../account/AccountContext';
import { useAuth } from '../auth/AuthContext';
import { ResearchPanel } from '../ResearchPanel';

export default function ResearchPage() {
  const { online } = useAccount();
  const { role, userId } = useAuth();
  return <>
    <PageHeader eyebrow="Intelligence" title="Research" subtitle="Draft strategy proposals with optional AI assistance. Proposals need independent human approval before a paused paper agent can be deployed." />
    <ResearchPanel online={online} role={role} userId={userId} />
  </>;
}
