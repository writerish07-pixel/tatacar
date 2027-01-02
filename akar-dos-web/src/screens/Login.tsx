import { useState } from 'react';
import { login, logout, post, saveSession, session, type AuthUser } from '../api';
import { ActionForm, Field, text, useUser } from '../ui';

const ShowPassword = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> Show password</label>;

export function Login({ onLogin }: { onLogin: (u: AuthUser) => void }) {
  const [show, setShow] = useState(false);
  return (
    <main className="login">
      <div className="card">
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>AKAR DOS</h1>
        <p className="muted">Sign in with the Login ID and password you were given.</p>
        <ActionForm label="Sign in" submit={async (f) => onLogin(await login(text(f, 'id'), String(f.get('password'))))}>
          <Field label="Login ID"><input name="id" autoComplete="username" autoCapitalize="characters" autoCorrect="off" spellCheck={false} required /></Field>
          <Field label="Password"><input name="password" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required /></Field>
          <ShowPassword on={show} set={setShow} />
        </ActionForm>
      </div>
    </main>
  );
}

/** The password was given by someone else. Nothing else opens until the person has one of their own. */
export function FirstPassword({ onDone }: { onDone: (u: AuthUser) => void }) {
  const user = useUser();
  const [show, setShow] = useState(false);
  return (
    <main className="login">
      <div className="card">
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>Welcome, {user.name}</h1>
        <p className="muted">Choose your own password. Use it from the next sign-in, with the Login ID <b>{user.salesTeamId}</b>.</p>
        <ActionForm label="Save and open my dashboard" submit={async (f) => {
          const [next, again] = [text(f, 'next'), text(f, 'again')];
          if (next !== again) throw new Error('The two passwords are not the same');
          saveSession(await post('/auth/password', { next }));
          onDone(session()!.user);
        }}>
          <Field label="New password" hint="At least 8 characters, no spaces"><input name="next" type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={8} maxLength={72} required /></Field>
          <Field label="New password again"><input name="again" type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required /></Field>
          <ShowPassword on={show} set={setShow} />
        </ActionForm>
        <button className="btn wide" onClick={() => void logout()}>Sign out</button>
      </div>
    </main>
  );
}
