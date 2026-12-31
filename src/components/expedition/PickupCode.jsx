import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { PICKUP_CODE_TTL_MS } from '../../utils/pickupCode';

// Code de retrait en grand, avec le temps restant depuis la date de la notification.
export default function PickupCode({ code, date }) {
  const expiresAt = Date.parse(date) + PICKUP_CODE_TTL_MS;
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className={`rounded-2xl p-4 text-center ${left ? 'bg-primary-50' : 'bg-surface-100'}`}>
      <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-surface-900">
        <KeyRound size={16} aria-hidden="true" /> Code de retrait
      </p>
      <p className={`mt-1 font-heading text-4xl font-extrabold tracking-[0.2em] ${left ? 'text-primary-800' : 'text-surface-400 line-through'}`}>
        {code}
      </p>
      <p className="mt-1 text-xs text-surface-600" role="status">
        {left
          ? `À montrer à l’agent · valable encore ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
          : 'Ce code n’est plus valable : demandez à l’agent d’en relancer un nouveau.'}
      </p>
    </div>
  );
}
