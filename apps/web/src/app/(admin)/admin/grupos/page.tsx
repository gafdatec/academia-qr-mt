import type { Metadata } from 'next';
import { GroupsScreen } from './groups-screen';

export const metadata: Metadata = { title: 'Grupos y horarios' };

export default function GroupsPage() {
  return <GroupsScreen />;
}
