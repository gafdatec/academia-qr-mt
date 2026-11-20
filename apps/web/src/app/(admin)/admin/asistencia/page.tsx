import type { Metadata } from 'next';
import { AttendanceScreen } from './attendance-screen';

export const metadata: Metadata = { title: 'Asistencias' };

export default function AttendancePage() {
  return <AttendanceScreen />;
}
