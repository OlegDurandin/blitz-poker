import { useEffect, useState } from 'react';
import { utcDay } from './session';
export function useUtcDay() {
  const [day, setDay] = useState(() => utcDay());
  useEffect(() => {
    const update = () => setDay(utcDay());
    const timer = window.setInterval(update, 1000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  return day;
}
