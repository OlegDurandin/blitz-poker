import { useEffect, useRef, useState, type ReactNode } from 'react';
import { platform } from './index';
import { chooseVk, vkChoice, vkPolicy as policy, vkRating as rating, vkTerms as terms, type VkChoice } from './vkConsent';

const support = 'https://vk.ru/oleg.durandin';

export function VkContacts() {
  return <div className="vk-links">
    {terms && <a href={terms} target="_blank" rel="noopener noreferrer">Пользовательское соглашение</a>}
    {policy && <a href={policy} target="_blank" rel="noopener noreferrer">Политика конфиденциальности</a>}
    <a href={support} target="_blank" rel="noopener noreferrer">Поддержка и удаление данных</a>
  </div>;
}

export function VkAccess({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(() => platform.name === 'vk' ? vkChoice() : null);
  const [shareProfile, setShareProfile] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (acceptedTerms || choice === 'declined' || choice === 'review') heading.current?.focus();
  }, [acceptedTerms, choice]);
  const choose = (value: VkChoice) => { chooseVk(value); setChoice(value); };
  const decline = () => {
    setShareProfile(false);
    setAcceptedTerms(false);
    choose('declined');
  };
  if (platform.name !== 'vk' || choice === 'basic' || choice === 'profile') return <>{children}</>;
  return <main className="home vk-welcome">
    <header className="brand"><span className="brand__name">BLITZ POKER</span><strong>{rating}</strong></header>
    <h1 ref={heading} tabIndex={-1}>{choice === 'declined' ? 'Вход отменён' : acceptedTerms ? 'Согласие на обработку данных' : 'Перед первой раздачей'}</h1>
    {choice !== 'declined' && (acceptedTerms
      ? <p>Я разрешаю ИП Дурандину Олегу Владимировичу использовать мой VK ID и данные входа для доступа к игре, сохранять на сервере результаты матчей и ответы на задачи для ведения профиля, а также регистрировать технические события и мой выбор. Отозвать согласие можно через поддержку.</p>
      : <p>Blitz Poker предназначен для игроков от 18 лет. Вы играете на виртуальные фишки, которые нельзя купить или вывести.</p>)}
    <VkContacts />
    {choice === 'declined'
      ? <button className="btn btn--secondary btn--block" onClick={() => choose('review')}>Пересмотреть решение</button>
      : <>
        {acceptedTerms ? <>
          <label className="vk-profile-choice"><input type="checkbox" checked={shareProfile} onChange={e => setShareProfile(e.target.checked)} />
            Разрешаю сохранить имя и фото из VK и показывать их за столом. Если я создам комнату, их увидят также при открытии ссылки или вводе кода.</label>
          <button className="btn btn--primary btn--block" onClick={() => choose(shareProfile ? 'profile' : 'basic')}>Даю согласие и начинаю игру</button>
        </> : <>
          <p>Продолжая, вы подтверждаете, что вам исполнилось 18 лет, и принимаете пользовательское соглашение и политику конфиденциальности.</p>
          <button className="btn btn--primary btn--block" onClick={() => setAcceptedTerms(true)}>Принимаю условия</button>
        </>}
        <button className="btn btn--secondary btn--block" onClick={decline}>Отказаться</button>
      </>}
  </main>;
}
