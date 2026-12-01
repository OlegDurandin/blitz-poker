import { expect, it, vi } from 'vitest';
const sdk = vi.hoisted(() => ({ onViewHidden: vi.fn(), haptic: vi.fn() }));
vi.mock('../platform', () => ({ platform: sdk }));
import { actionFeedback, connectFeedbackVisibility } from './feedback';
it('stops active audio on VK hide and waits for a new action after restore', () => {
  let hidden!: (value: boolean) => void;
  sdk.onViewHidden.mockImplementation(cb => { hidden = cb; return () => {}; });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('localStorage', {getItem: () => '{"sound":true}'});
  const close = vi.fn(async () => {});
  const resume = vi.fn(async () => {});
  vi.stubGlobal('AudioContext', class {
    close = close; resume = resume;
    createOscillator() { return { frequency: {}, connect: () => ({connect: () => {}}), start: vi.fn(), stop: vi.fn() }; }
    createGain() { return { gain: {setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn()} }; }
  });
  const off = connectFeedbackVisibility();
  actionFeedback(); hidden(true); actionFeedback();
  expect(close).toHaveBeenCalledOnce();
  expect(resume).toHaveBeenCalledOnce();
  hidden(false);
  expect(resume).toHaveBeenCalledOnce();
  actionFeedback();
  expect(resume).toHaveBeenCalledTimes(2);
  off(); vi.unstubAllGlobals();
});
