import { afterEach, expect, it, vi } from 'vitest';
const sdk = vi.hoisted(() => ({ send: vi.fn(), supportsAsync: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() }));
vi.mock('@vkontakte/vk-bridge', () => ({ default: sdk }));
import { vk } from './vk';
import { chooseVk } from './vkConsent';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('asks for profile information only for the account that opted in', async () => {
  const values = new Map<string,string>();
  const loc = { search: '?vk_user_id=1' };
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) });
  vi.stubGlobal('location', loc);
  vi.stubGlobal('window', { setTimeout, location: loc });
  chooseVk('basic');
  expect(await vk.getUser()).toBeNull();
  expect(sdk.send).not.toHaveBeenCalled();
  chooseVk('profile');
  sdk.send.mockResolvedValue({ first_name: 'Игрок' });
  expect((await vk.getUser())?.name).toBe('Игрок');
  loc.search = '?vk_user_id=2';
  expect(vk.authProof()).toBeNull();
  expect(await vk.getUser()).toBeNull();
});

it('cancels a pending native banner on leaving history and hides a displayed one', async () => {
  vi.stubEnv('VITE_VK_BANNER_ADS', '1');
  let resolve!: (value: boolean) => void;
  sdk.supportsAsync.mockReturnValueOnce(new Promise(r => { resolve = r; }));
  vk.historyBanner!(true);
  vk.historyBanner!(false);
  resolve(true);
  await Promise.resolve();
  expect(sdk.send).not.toHaveBeenCalled();
  sdk.supportsAsync.mockResolvedValue(true); sdk.send.mockResolvedValue({ result: true });
  vk.historyBanner!(true);
  await Promise.resolve(); await Promise.resolve();
  expect(sdk.send).toHaveBeenCalledWith('VKWebAppShowBannerAd', {banner_location:'bottom', layout_type:'resize'});
  vk.historyBanner!(false);
  expect(sdk.send).toHaveBeenCalledWith('VKWebAppHideBannerAd');
});
