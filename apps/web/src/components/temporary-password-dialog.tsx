'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';

/**
 * Shows a temporary password ONCE (B5: never stored in clear, never shown again). The value
 * lives only in this dialog's props: closing it calls `onDone`, which resets the mutation so
 * the answer leaves memory (the mutations use `gcTime: 0`).
 */
export function TemporaryPasswordDialog({
  password,
  username,
  title,
  onDone,
}: {
  password: string | null;
  username: string;
  title: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false); // clipboard blocked: the admin can still select the text
    }
  };

  return (
    <Modal
      open={password !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onDone();
        }
      }}
      title={title}
      description={`Usuario: ${username}`}
      size="sm"
      footer={
        <Button
          onClick={() => {
            setCopied(false);
            onDone();
          }}
        >
          Listo, ya la entregué
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert tone="info">
          <p>
            Esta contraseña se muestra <strong>una sola vez</strong>. Entrégala a la persona por un
            medio seguro; al ingresar, el sistema le pedirá crear una nueva.
          </p>
        </Alert>
        <div className="flex items-center gap-2">
          <output
            aria-label="Contraseña temporal"
            className="min-h-11 flex-1 rounded-lg border border-line bg-mist px-3 py-2 font-mono text-lg tracking-wider break-all text-heading select-all"
          >
            {password}
          </output>
          <Button variant="secondary" onClick={copy} aria-label="Copiar contraseña">
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span className="hidden sm:inline">{copied ? 'Copiada' : 'Copiar'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
