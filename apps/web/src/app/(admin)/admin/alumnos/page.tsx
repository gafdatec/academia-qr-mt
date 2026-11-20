import type { Metadata } from 'next';
import { StudentsScreen } from './students-screen';

export const metadata: Metadata = { title: 'Alumnos' };

export default function StudentsPage() {
  return <StudentsScreen />;
}
