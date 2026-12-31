import { login, type AuthUser } from '../api';
import { ActionForm, Field, text } from '../ui';

export function Login({ onLogin }: { onLogin: (u: AuthUser) => void }) {
  return (
    <main className="login">
      <div className="card">
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>AKAR DOS</h1>
        <p className="muted">Sign in with the Login ID and password set on Staff. Capital letters in the Login ID do not matter.</p>
        <ActionForm label="Sign in" submit={async (f) => onLogin(await login(text(f, 'id').toUpperCase(), String(f.get('password'))))}>
          <Field label="Login ID"><input name="id" autoComplete="username" autoCapitalize="characters" required /></Field>
          <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
        </ActionForm>
      </div>
    </main>
  );
}
