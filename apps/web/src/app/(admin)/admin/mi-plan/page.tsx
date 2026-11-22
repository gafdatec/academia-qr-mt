import type { Metadata } from 'next';
import { MyPlanScreen } from './my-plan-screen';

export const metadata: Metadata = { title: 'Mi plan' };

export default function MyPlanPage() {
  return <MyPlanScreen />;
}
