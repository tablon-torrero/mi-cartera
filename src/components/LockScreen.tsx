import { useCallback, useEffect, useRef, useState } from 'react';
import { PIN_LENGTH } from '../lock';
import { Icon } from './ui';

const MAX_TRIES = 5;
const LOCK_MS = 30_000;
const LS_FAILS = 'cartera.pinFails';
const LS_UNTIL = 'cartera.pinLockUntil';

type Props =
  | { mode: 'create'; message: string; onCreate: (pin: string) => Promise<void> }
  | { mode: 'unlock'; message?: string; onUnlock: (pin: string) => Promise<boolean>; onForgot: () => void };

export function LockScreen(props: Props) {
  const [pin, setPinState] = useState('');
  const pinRef = useRef('');
  const setPin = (v: string) => {
    pinRef.current = v;
    setPinState(v);
  };
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const lockUntil = Number(localStorage.getItem(LS_UNTIL) ?? 0);
  const locked = props.mode === 'unlock' && lockUntil > now;

  useEffect(() => {
    if (!locked) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [locked]);

  const submit = useCallback(
    async (value: string) => {
      setBusy(true);
      try {
        if (props.mode === 'create') {
          if (first == null) {
            setFirst(value);
            setPin('');
            setError('');
            return;
          }
          if (value !== first) {
            setFirst(null);
            setPin('');
            setError('Los dos PIN no coinciden. Vuelve a crearlo.');
            return;
          }
          await props.onCreate(value);
        } else {
          const ok = await props.onUnlock(value);
          if (ok) {
            localStorage.removeItem(LS_FAILS);
            localStorage.removeItem(LS_UNTIL);
            return;
          }
          const fails = Number(localStorage.getItem(LS_FAILS) ?? 0) + 1;
          localStorage.setItem(LS_FAILS, String(fails));
          setPin('');
          if (fails >= MAX_TRIES) {
            localStorage.setItem(LS_UNTIL, String(Date.now() + LOCK_MS));
            localStorage.setItem(LS_FAILS, '0');
            setNow(Date.now());
            setError(`Demasiados intentos. Espera ${LOCK_MS / 1000} segundos.`);
          } else setError(`PIN incorrecto. Te quedan ${MAX_TRIES - fails} intentos.`);
        }
      } finally {
        setBusy(false);
      }
    },
    [props, first],
  );

  const press = useCallback(
    (d: string) => {
      // la ref evita perder dígitos si se teclea más rápido de lo que React repinta
      if (busy || locked || pinRef.current.length >= PIN_LENGTH) return;
      const next = pinRef.current + d;
      pinRef.current = next;
      setPin(next);
      if (next.length === PIN_LENGTH) void submit(next);
    },
    [busy, locked, submit],
  );
  const back = useCallback(() => {
    pinRef.current = pinRef.current.slice(0, -1);
    setPin(pinRef.current);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, back]);

  const title =
    props.mode === 'unlock' ? 'Introduce tu PIN' : first == null ? 'Crea tu PIN de 6 dígitos' : 'Repite el PIN';
  const secs = Math.ceil((lockUntil - now) / 1000);

  return (
    <div className="lock">
      <div className="lock-card">
        <img src="./icon.svg" alt="" width={52} height={52} />
        <h1>{title}</h1>
        {props.message && <p className="lock-msg">{props.message}</p>}
        <div className="dots" aria-label={`${pin.length} de ${PIN_LENGTH} dígitos`} role="status">
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <i key={i} className={i < pin.length ? 'on' : ''} />
          ))}
        </div>
        <p className="lock-error" role="alert">
          {locked ? `Demasiados intentos. Espera ${secs} s.` : error}
        </p>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} disabled={busy || locked}>{d}</button>
          ))}
          <span />
          <button type="button" onClick={() => press('0')} disabled={busy || locked}>0</button>
          <button type="button" onClick={back} aria-label="Borrar dígito" disabled={busy || locked}><Icon name="back" /></button>
        </div>
        {props.mode === 'unlock' && (
          <button type="button" className="btn ghost small lock-forgot" onClick={props.onForgot}>He olvidado el PIN</button>
        )}
      </div>
    </div>
  );
}

export function Splash({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="lock">
      <div className="lock-card">
        <img src="./icon.svg" alt="" width={52} height={52} />
        <h1>{title}</h1>
        {text && <p className="lock-msg">{text}</p>}
        {action}
      </div>
    </div>
  );
}
