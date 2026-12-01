import { useEffect, useState, useSyncExternalStore } from 'react';
import { feedbackSettings } from '../game/feedback';
import { botName } from '../game/opponents';
import { chooseLine, speechDelay, SPEECH_DURATION, type SpeechEvent } from '../game/opponentSpeech';
import type { Opponent } from '../engine/types';

// Keep cooldown across table/result mounts and ignore repeated server snapshots.
const seen = new Map<string, { event: string; at: number }>();
const lastLine = new Map<Opponent, string>();
function subscribe(notify: () => void) {
  window.addEventListener('blitz-feedback', notify);
  window.addEventListener('storage', notify);
  return () => { window.removeEventListener('blitz-feedback', notify); window.removeEventListener('storage', notify); };
}

export function OpponentSpeech({ event }: { event: SpeechEvent | null }) {
  const enabled = useSyncExternalStore(subscribe, () => feedbackSettings().speech, () => true);
  const [shown, setShown] = useState<{ match: string; hand: number; text: string } | null>(null);
  const { match, hand, who, kind, key } = event ?? {};
  useEffect(() => {
    if (!enabled) { setShown(null); return; }
    if (!match || !hand || !who || !kind || !key) return;
    const wait = speechDelay(seen.get(match), key, kind, Date.now());
    if (wait === null) return;
    const timer = window.setTimeout(() => {
      const line = chooseLine(who, kind, lastLine.get(who));
      lastLine.set(who, line);
      if (seen.size >= 24 && !seen.has(match)) seen.delete(seen.keys().next().value!);
      seen.set(match, { event: key, at: Date.now() });
      setShown({ match, hand, text: `${botName(who)} · «${line}»` });
    }, wait);
    return () => window.clearTimeout(timer);
  }, [enabled, match, hand, who, kind, key]);
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), SPEECH_DURATION);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return enabled && shown && shown.match === match && shown.hand === hand
    ? <p className="opponent-speech" role="status">{shown.text}</p> : null;
}
