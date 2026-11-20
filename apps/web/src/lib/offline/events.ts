/**
 * "Offline data changed" signal: the queue, the roster or the device of this browser. Other tabs
 * hear it through a BroadcastChannel, so two open tabs show the same pending count.
 */
const CHANNEL = 'alq-offline';
const local = new EventTarget();
let channel: BroadcastChannel | null | undefined;

function broadcast(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
    channel?.addEventListener('message', () => local.dispatchEvent(new Event('change')));
  }
  return channel;
}

export function notifyOfflineChange(): void {
  local.dispatchEvent(new Event('change'));
  try {
    broadcast()?.postMessage('change');
  } catch {
    // a closed channel only loses the cross-tab hint
  }
}

export function onOfflineChange(listener: () => void): () => void {
  broadcast();
  local.addEventListener('change', listener);
  return () => local.removeEventListener('change', listener);
}
