// VK Mini Apps: vk-bridge, launch parameters signed by VK, invites as
// https://vk.com/app<id>#room=<id>.

import bridge from '@vkontakte/vk-bridge';
import { vkChoice, vkNotice } from './vkConsent';
import { parseRoom } from '../pvp/config';
import { clearRoomFromLocation, clipboardCopy, onHashInvite, roomFromLocation } from './browser';
import type { Platform, PlatformUser } from './types';

let hapticsSupported = false;

/** Opened inside VK: the launch parameters carry VK's signature. */
export function isVk(): boolean {
  const q = new URLSearchParams(window.location.search);
  return q.has('sign') && q.has('vk_user_id');
}

/** Outside VK some bridge calls never answer; don't wait for them forever. */
function withTimeout<T>(p: Promise<T>, ms = 1500): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error('timeout')), ms))]);
}

function appId(): string | null {
  return new URLSearchParams(window.location.search).get('vk_app_id') ?? import.meta.env.VITE_VK_APP_ID ?? null;
}

/**
 * An invite link tapped while the app is already open: VK does not reload the
 * page, it reports the new fragment (and some clients change the hash).
 */
function onVkInvite(cb: (roomId: string) => void): () => void {
  const listener = (e: { detail?: { type?: string; data?: unknown } }) => {
    if (e.detail?.type !== 'VKWebAppLocationChanged') return;
    const loc = (e.detail.data as { location?: unknown } | undefined)?.location;
    const id = typeof loc === 'string' ? parseRoom(loc) : null;
    if (id) cb(id);
  };
  bridge.subscribe(listener as Parameters<typeof bridge.subscribe>[0]);
  const offHash = onHashInvite(cb);
  return () => {
    bridge.unsubscribe(listener as Parameters<typeof bridge.unsubscribe>[0]);
    offHash();
  };
}

// Only the history screen owns the native banner. Ignore a delayed availability
// check if navigation changed while the bridge was answering.
let bannerGeneration = 0;
let bannerRequested = false;

let profileRequest: { owner: string | null; result: Promise<PlatformUser | null> } | undefined;

export const vk: Platform = {
  name: 'vk',
  label: 'VK',
  canHost: true,

  init() {
    bridge.send('VKWebAppInit').catch(() => {});
    bridge
      .supportsAsync('VKWebAppTapticSelectionChanged')
      .then((ok) => (hapticsSupported = ok))
      .catch(() => {});
  },

  onViewHidden(notify) {
    const listener: Parameters<typeof bridge.subscribe>[0] = ({ detail }) => {
      if (detail.type === 'VKWebAppViewHide') notify(true);
      if (detail.type === 'VKWebAppViewRestore') notify(false);
    };
    bridge.subscribe(listener);
    return () => bridge.unsubscribe(listener);
  },

  historyBanner(visible) {
    if (import.meta.env.VITE_VK_BANNER_ADS !== '1') return;
    const generation = ++bannerGeneration;
    if (!visible) {
      if (bannerRequested) void bridge.send('VKWebAppHideBannerAd').catch(() => {});
      bannerRequested = false;
      return;
    }
    void bridge.supportsAsync('VKWebAppShowBannerAd').then(async supported => {
      if (!supported || generation !== bannerGeneration) return;
      bannerRequested = true;
      await bridge.send('VKWebAppShowBannerAd', { banner_location: 'bottom', layout_type: 'resize' });
      if (!bannerRequested) await bridge.send('VKWebAppHideBannerAd');
    }).catch(() => {});
  },

  haptic() {
    if (hapticsSupported) bridge.send('VKWebAppTapticSelectionChanged').catch(() => {});
  },

  async getUser(): Promise<PlatformUser | null> {
    if (vkChoice() !== 'profile') return null;
    const owner = new URLSearchParams(window.location.search).get('vk_user_id');
    if (profileRequest?.owner !== owner) {
      // Home and authentication can request the profile together. Respect a
      // native refusal for this visit; a fresh choice in settings reloads it.
      const result = withTimeout(bridge.send('VKWebAppGetUserInfo'))
        .then(u => ({ name: u.first_name, photo: u.photo_100 ?? null }))
        .catch(() => null);
      profileRequest = { owner, result };
    }
    return profileRequest.result;
  },

  async share(link) {
    try {
      // The share sheet stays open while the user picks a chat: allow time.
      await withTimeout(bridge.send('VKWebAppShare', { link }), 120_000);
      return true;
    } catch {
      return false;
    }
  },

  async copy(text) {
    try {
      await withTimeout(bridge.send('VKWebAppCopyText', { text }));
      return true;
    } catch {
      return clipboardCopy(text);
    }
  },

  authProof() {
    const choice = vkChoice();
    if (choice !== 'basic' && choice !== 'profile') return null;
    return { launch_params: window.location.search.slice(1), vk_consent: { notice: vkNotice, share_profile: choice === 'profile' } };
  },

  /**
   * VK passes the part after `#` to the Mini App as `location.hash` (not on
   * every client: room codes are the fallback that always works).
   */
  inviteLink(roomId) {
    const id = appId();
    return id ? `https://vk.com/app${id}#room=${roomId}` : null;
  },

  launchRoom: roomFromLocation,
  clearLaunchRoom: clearRoomFromLocation,
  onInvite: onVkInvite,
};
