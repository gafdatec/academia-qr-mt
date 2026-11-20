'use client';

import { useCallback, useEffect, useState } from 'react';
import type { QueuedCommand } from './db';
import { onOfflineChange } from './events';
import { listCommands } from './queue';

/** The user's queue (all states), re-read on every offline change (this tab or another). */
export function useCommands(userId: string): { commands: QueuedCommand[]; loaded: boolean } {
  const [commands, setCommands] = useState<QueuedCommand[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    setCommands(await listCommands(userId));
    setLoaded(true);
  }, [userId]);
  useEffect(() => {
    void reload();
    return onOfflineChange(() => void reload());
  }, [reload]);
  return { commands, loaded };
}
