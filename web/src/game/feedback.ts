import { platform } from '../platform';

export interface FeedbackSettings { sound: boolean; haptics: boolean; speech: boolean }
const KEY = 'blitz.feedback.v1';
const defaults: FeedbackSettings = { sound: false, haptics: true, speech: true };
let memory: FeedbackSettings = defaults;
let sessionOnly = false;
export function feedbackSettings(): FeedbackSettings {
  if (sessionOnly) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return memory;
    const s = JSON.parse(raw);
    return { sound: s.sound === true, haptics: s.haptics !== false, speech: s.speech !== false };
  } catch { return memory; }
}
export function saveFeedback(settings: FeedbackSettings) {
  memory = settings;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); sessionOnly = false; }
  catch { sessionOnly = true; }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('blitz-feedback'));
}
let audio: AudioContext | undefined;
let platformHidden = false;
export function connectFeedbackVisibility() {
  const silence = () => {
    if (!audio) return;
    void audio.close().catch(() => {});
    audio = undefined;
  };
  const changed = () => { if (document.hidden) silence(); };
  document.addEventListener('visibilitychange', changed);
  const off = platform.onViewHidden?.(hidden => {
    platformHidden = hidden;
    if (hidden) silence();
  });
  return () => { off?.(); document.removeEventListener('visibilitychange', changed); };
}
/** Called only from an explicit user action; never drives game state. */
export function actionFeedback() {
  if (platformHidden || document.hidden) return;
  const settings = feedbackSettings();
  if (settings.haptics) platform.haptic();
  if (!settings.sound || typeof AudioContext === 'undefined') return;
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 520;
    gain.gain.setValueAtTime(0.025, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.08);
    tone.connect(gain).connect(audio.destination);
    tone.start(); tone.stop(audio.currentTime + 0.08);
  } catch { /* No audio support must never block an action. */ }
}
