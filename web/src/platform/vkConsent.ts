export const vkTerms = import.meta.env.VITE_VK_TERMS_URL || 'https://dev.vk.ru/ru/user-agreement';
export const vkPolicy = import.meta.env.VITE_VK_PRIVACY_URL || 'https://dev.vk.ru/ru/privacy-policy';
export const vkRating = '18+';
export const vkNotice = import.meta.env.VITE_VK_NOTICE_VERSION || '2026-12-01.vk-standard';
export type VkChoice = 'basic' | 'profile' | 'declined' | 'review';
let visit: { key: string; value: VkChoice } | undefined;

function key() {
  const owner = new URLSearchParams(location.search).get('vk_user_id');
  return `blitz.vk.consent.v${vkNotice}.${owner}.${vkRating ?? ''}|${vkTerms ?? ''}|${vkPolicy ?? ''}`;
}
export function vkChoice(): VkChoice | null {
  const id = key();
  if (visit?.key === id) return visit.value;
  try {
    const value = localStorage.getItem(id);
    return value === 'basic' || value === 'profile' || value === 'declined' ? value : null;
  } catch { return null; }
}
export function chooseVk(value: VkChoice) {
  const id = key();
  visit = { key: id, value };
  try { localStorage.setItem(id, value); } catch { /* The choice lasts for this visit. */ }
}
