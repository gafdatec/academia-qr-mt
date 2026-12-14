import { PageSkeleton } from '@/components/loading/skeletons';

/** F38 (M1): while the next admin screen loads, inside the shell (menu and top bar stay). */
export default function AdminLoading() {
  return <PageSkeleton label="Cargando la pantalla" />;
}
