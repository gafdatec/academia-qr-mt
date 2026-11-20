import { AUTH_POLICY } from '@alq/shared';

export function PasswordPolicyHint() {
  return (
    <ul className="list-disc space-y-0.5 pl-5">
      <li>Al menos {AUTH_POLICY.passwordMinLength} caracteres.</li>
      <li>Combina letras, números o símbolos; no repitas el mismo carácter.</li>
      <li>Sin espacios al inicio ni al final.</li>
    </ul>
  );
}
