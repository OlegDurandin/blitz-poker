import { Challenges, ChallengesCard } from './challenges/Challenges';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DailyScreen } from './daily/DailyChallenges';
import { useDailyChallenges } from './daily/useDailyChallenges';
import { ProfileScreen } from './profile/Profile';
import { syncTraining, TRAINING_EDIT, TRAINING_ERROR } from './challenges/sync';
import { accountKey, syncLocal } from './profile/api';
import { ConfirmDialog } from './components/Dialog';
import { OpponentPicker } from './components/OpponentPicker';
import { TablePicker } from './components/TablePicker';
import { PauseMenu } from './components/PauseMenu';
import type { Opponent } from './engine/types';
import { challengeEngine, engine, initEngine } from './engine/engine';
import { track } from './game/analytics';
import { quickStartTarget } from './game/quickStart';
import { botName } from './game/opponents';
import { completedMatches, storage, type ArchiveLoad } from './game/storage';
import { useGame } from './game/useGame';
import { tableStorage } from './game/tableStorage';
import { useTableGame } from './game/useTableGame';
import { PVP_URL, activeRoom, devUserId } from './pvp/config';
import { platform } from './platform';
import { useDuel } from './pvp/useDuel';
import { Duel } from './screens/Duel';
import { History } from './screens/History';
import { Home } from './screens/Home';
import { Replay } from './screens/Replay';
import { Result } from './screens/Result';
import { Ring } from './screens/Ring';
import { RingResult } from './screens/RingResult';
import { Rules } from './screens/Rules';
import { Stats, matchDate, matchLabel } from './screens/Stats';
import { EngineError, SaveError } from './screens/SaveError';
import { Table } from './screens/Table';
import { TableOnline } from './screens/TableOnline';

type Screen =
  | { name: 'loading' }
  | { name: 'home' }
  | { name: 'challenges'; resume?: boolean }
  | { name: 'table' }
  | { name: 'result' }
  /** "Третий не лишний": a table with bots, and its standings. */
  | { name: 'ring' }
  | { name: 'ring_result' }
  /** A table with friends on the server: `invite` from a link or code, else this player hosts. */
  | { name: 'table_online'; invite: string | null; seats: number; solo?: Opponent }
  | { name: 'stats' }
  /** `invite`: room id from an invite link; null when this player hosts. */
  | { name: 'duel'; invite: string | null; byCode?: boolean }
  | { name: 'hands'; matchId: string; from: HistorySource }
  | { name: 'replay'; matchId: string; hand: number; from: HistorySource }
  | { name: 'save_error'; code: string }
  | { name: 'engine_error' };

type Confirm = 'quit' | 'restart' | 'quit_table' | null;

/** Where the hand list was opened from: the just-finished match or the archive. */
type HistorySource = 'result' | 'stats';

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [profileOpen, setProfileOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const daily = useDailyChallenges();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [justFinished, setJustFinished] = useState(false);
  const [archive, setArchive] = useState<ArchiveLoad | null>(null);
  const [opponent, setOpponent] = useState<Opponent>(() => storage.loadOpponent());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const game = useGame({ paused: screen.name === 'challenges' || dailyOpen || profileOpen || menuOpen || rulesOpen || confirm !== null });
  const ring = useTableGame({ paused: screen.name === 'challenges' || dailyOpen || profileOpen || menuOpen || rulesOpen || confirm !== null });
  const duel = useDuel(screen.name === 'duel' || screen.name === 'table_online');

  const engineReady = screen.name !== 'loading' && screen.name !== 'engine_error';
  useEffect(() => {
    const owner = accountKey();
    if (!engineReady || !owner || !PVP_URL) return;
    const catalog = challengeEngine.catalog();
    const ids = catalog.challenges.map(c => c.id);
    let stopped = false, running = false, queued = false;
    let timer: number;
    const sync = async () => {
      if (running) { queued = true; return; }
      running = true;
      try { await syncTraining(owner, catalog.version, ids); }
      catch { if (!stopped) window.dispatchEvent(new Event(TRAINING_ERROR)); }
      finally {
        running = false;
        if (!stopped && queued) { queued = false; schedule(); }
      }
    };
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(sync, 200); };
    schedule();
    const interval = window.setInterval(schedule, 60_000);
    for (const event of [TRAINING_EDIT, 'focus', 'online']) window.addEventListener(event, schedule);
    return () => {
      stopped = true;
      for (const event of [TRAINING_EDIT, 'focus', 'online']) window.removeEventListener(event, schedule);
      window.clearTimeout(timer); window.clearInterval(interval);
    };
  }, [engineReady]);

  const showBanner = screen.name === 'stats' && !profileOpen && !dailyOpen && !rulesOpen;
  useEffect(() => {
    if (!showBanner) return;
    platform.historyBanner?.(true);
    return () => platform.historyBanner?.(false);
  }, [showBanner]);

  const roomView = duel.state.room?.game;
  const tableView = duel.state.table?.game;
  useEffect(() => {
    if (roomView || tableView) void daily.refresh();
  }, [roomView?.match_id, roomView?.view.hand_number, roomView?.view.phase,
    tableView?.match_id, tableView?.view.hand_number, tableView?.view.phase, daily.refresh]);
  useEffect(() => { if (screen.name === 'home') void daily.refresh(); }, [screen.name, daily.refresh]);

  const boot = useCallback(() => {
    setScreen({ name: 'loading' });
    initEngine()
      .then(() => {
        const saved = storage.loadMatch();
        track('app_open', {
          has_saved_match: saved.kind === 'ok',
          completed_matches: completedMatches(storage.loadStats()),
        });
        // An invite link opens its room directly; a saved Solo match stays as it is.
        // A reload during a duel returns to it, like an invite to one's own room.
        const launched = platform.launchRoom();
        const invite = launched ?? activeRoom.get();
        if (invite && PVP_URL) {
          track('duel_opened', { source: launched ? 'invite' : 'resume' });
          return setScreen({ name: 'duel', invite });
        }
        if (saved.kind === 'corrupt') return setScreen({ name: 'save_error', code: 'corrupt_save' });
        if (saved.kind === 'ok') {
          const check = engine.load(saved.saved.state);
          if (!check.ok) return setScreen({ name: 'save_error', code: check.error.code });
        }
        setScreen({ name: 'home' });
      })
      .catch((e) => {
        console.error(e);
        setScreen({ name: 'engine_error' });
      });
  }, []);

  useEffect(boot, [boot]);
  useEffect(() => {
    const open = () => setProfileOpen(true);
    const sync = () => { void syncLocal().catch(() => {}); };
    window.addEventListener('blitz:profile', open);
    window.addEventListener('online', sync);
    window.addEventListener('focus', sync);
    const timer = window.setInterval(sync, 30_000);
    sync();
    return () => { window.removeEventListener('blitz:profile', open); window.removeEventListener('online', sync); window.removeEventListener('focus', sync); window.clearInterval(timer); };
  }, []);

  // Opens a friend's room: from an invite tapped while the app was already
  // open, or a link pasted on the duel screen. A room of one's own that nobody
  // has joined yet is left for it; a match in progress is never interrupted:
  // during a solo game (or before boot) the invite waits for the home screen.
  const duelRef = useRef(duel);
  duelRef.current = duel;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const queuedInvite = useRef<string | null>(null);
  const openInvite = useCallback((id: string) => {
    if (!PVP_URL) return;
    if (['loading', 'table', 'ring', 'challenges', 'save_error', 'engine_error'].includes(screenRef.current.name)) {
      queuedInvite.current = id;
      return;
    }
    queuedInvite.current = null;
    const room = duelRef.current.state.room;
    if (room && room.room_id === id) return;
    if (room && room.status !== 'waiting' && room.status !== 'closed') return;
    if (room) duelRef.current.leave();
    // A table in play is never interrupted either; an empty lobby is kept.
    const table = duelRef.current.state.table;
    if (table && table.table_id === id) return;
    if (table && table.status !== 'lobby' && table.status !== 'closed') return;
    track('duel_opened', { source: 'invite' });
    setScreen({ name: 'duel', invite: id });
  }, []);

  useEffect(() => {
    // Boot (or a click) already opened that room: nothing left to do later.
    if (screen.name === 'duel' && screen.invite === queuedInvite.current) queuedInvite.current = null;
    if (screen.name === 'home' && queuedInvite.current) openInvite(queuedInvite.current);
  }, [screen, openInvite]);

  useEffect(
    () =>
      platform.onInvite(openInvite),
    [openInvite],
  );

  // Saves already happen after every action; this covers the app going to background.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      game.retrySave();
      ring.retrySave();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [game.retrySave, ring.retrySave]);

  const onTable = () => {
    if (tableStorage.load().kind !== 'none') {
      const resumed = ring.resume();
      if (resumed) return setScreen(resumed.view.phase === 'match_over' ? { name: 'ring_result' } : { name: 'ring' });
      // An unreadable table is dropped rather than blocking the mode.
      tableStorage.clear();
    }
    setTablePickerOpen(true);
  };

  const canHostOnline = Boolean(PVP_URL) && (platform.canHost || devUserId() !== null);
  const openTable = useCallback((id: string) => setScreen({ name: 'table_online', invite: id, seats: 3 }), []);

  const startTable = (bots: Opponent[]) => {
    setTablePickerOpen(false);
    if (bots.length === 1) {
      const against = bots[0];
      setOpponent(against);
      storage.saveOpponent(against);
      if (storage.loadMatch().kind !== 'none') {
        setConfirm('restart');
      } else startRealMatch(against);
    } else if (ring.start(bots)) setScreen({ name: 'ring' });
  };

  const ringView = ring.session?.view;

  const toTable = (ok: unknown) => ok && setScreen({ name: 'table' });

  const startLocalMatch = (against: Opponent = opponent) => toTable(game.startMatch(against));
  const startRealMatch = (against: Opponent = opponent) => {
    const existing = activeRoom.get();
    const target = quickStartTarget(Boolean(PVP_URL), Boolean(accountKey()), navigator.onLine !== false, existing);
    if (target === 'resume') openInvite(existing!);
    else if (target === 'server') setScreen({ name: 'table_online', invite: null, seats: 2, solo: against });
    else startLocalMatch(against);
  };

  const onStart = () => {
    const firstLaunch = !storage.isTutorialDone();
    track('start_click', { first_launch: firstLaunch });
    if (platform.name !== 'vk' && PVP_URL && accountKey()) startRealMatch();
    else if (firstLaunch) toTable(game.startTutorial());
    else startRealMatch();
  };

  const onContinue = () => {
    const out = game.resumeMatch();
    if (out.ok) setScreen(out.session.view.phase === 'match_over' ? { name: 'result' } : { name: 'table' });
    else setScreen({ name: 'save_error', code: out.code });
  };

  const onContinueTutorial = () => {
    const out = game.resumeTutorial();
    if (out.ok) setScreen(out.session.view.phase === 'match_over' ? { name: 'result' } : { name: 'table' });
    else {
      storage.clearTutorial();
      toTable(game.startTutorial());
    }
  };

  const skipTutorial = () => {
    game.finishTutorial(true);
    if (storage.loadMatch().kind === 'ok') goHome();
    else startRealMatch();
  };

  const onNext = () => {
    const view = game.session?.view;
    if (view?.kind === 'tutorial') {
      game.finishTutorial(false);
      if (storage.loadMatch().kind === 'ok') goHome();
      else startRealMatch();
      return;
    }
    const next = game.nextHand();
    if (next?.view.phase === 'match_over') setScreen({ name: 'result' });
  };

  const goHome = () => {
    setMenuOpen(false);
    setConfirm(null);
    setScreen({ name: 'home' });
  };

  const view = game.session?.view;

  const openStats = () => {
    setArchive(storage.loadArchive());
    track('match_history_opened', { source: 'home' });
    setScreen({ name: 'stats' });
  };

  /** Hands of a match: the live result for 'result', the archive for 'stats'. */
  const handsFor = (matchId: string, from: HistorySource) => {
    if (from === 'result') return view?.match_id === matchId ? view.history : null;
    return archive?.matches.find((m) => m.id === matchId)?.hands ?? null;
  };

  const historyScreen = screen.name === 'hands' || screen.name === 'replay' ? screen : null;
  const historyHands = historyScreen ? handsFor(historyScreen.matchId, historyScreen.from) : null;
  const replayHand =
    screen.name === 'replay' ? (historyHands?.find((h) => h.number === screen.hand) ?? null) : null;

  // Never leave the user on an empty screen without a way back.
  const orphaned =
    (screen.name === 'table' && !view) ||
    (screen.name === 'result' && !view?.result) ||
    (screen.name === 'ring' && !ringView) ||
    (screen.name === 'ring_result' && !ringView?.result) ||
    (screen.name === 'stats' && !archive) ||
    (screen.name === 'hands' && !historyHands) ||
    (screen.name === 'replay' && !replayHand);
  useEffect(() => {
    if (orphaned) setScreen({ name: 'home' });
  }, [orphaned]);

  let content: React.ReactNode = null;

  switch (screen.name) {
    case 'loading':
      content = (
        <main className="center-screen" aria-busy="true">
          <div className="loader" aria-label="Загрузка" />
        </main>
      );
      break;
    case 'engine_error':
      content = <EngineError onRetry={boot} />;
      break;
    case 'save_error':
      content = (
        <SaveError
          code={screen.code}
          onNewGame={() => {
            storage.clearMatch();
            startRealMatch();
          }}
        />
      );
      break;
    case 'home':
      content = (
        <Home
          stats={game.stats}
          hasSavedMatch={storage.loadMatch().kind === 'ok'}
          tutorialInProgress={!storage.isTutorialDone() && storage.loadTutorial().kind === 'ok'}
          justFinished={justFinished}
          onTutorial={() => storage.loadTutorial().kind === 'ok' ? onContinueTutorial() : toTable(game.startTutorial())}
          onStart={onStart}
          onContinue={onContinue}
          onRestart={() => setConfirm('restart')}
          onContinueTutorial={onContinueTutorial}
          onSkipTutorial={skipTutorial}
          onRules={() => setRulesOpen(true)}
          onStats={openStats}
          challengesCard={<ChallengesCard onOpen={() => setScreen({ name: 'challenges' })} onContinue={() => setScreen({ name: 'challenges', resume: true })} />}
          onProfile={PVP_URL && (platform.canHost || devUserId() !== null) ? () => setProfileOpen(true) : undefined}
          onDuel={
            // Hosting needs a messenger sign-in; guests can only join by code.
            PVP_URL && (platform.canHost || devUserId() !== null)
              ? () => {
                  track('duel_opened', { source: 'home' });
                  setScreen({ name: 'duel', invite: null });
                }
              : undefined
          }
          onJoinByCode={
            PVP_URL
              ? () => {
                  track('duel_opened', { source: 'code' });
                  setScreen({ name: 'duel', invite: null, byCode: true });
                }
              : undefined
          }
          opponent={opponent}
          onPickOpponent={() => setPickerOpen(true)}
          onResumeRoom={activeRoom.get() ? () => openInvite(activeRoom.get()!) : undefined}
          onFriends={canHostOnline ? () => { track('duel_opened', { source: 'home_friends' }); setTablePickerOpen(true); } : undefined}
          onTable={onTable}
          hasSavedTable={tableStorage.load().kind === 'ok'}
        />
      );
      break;
    case 'challenges':
      content = <Challenges onExit={goHome} resume={screen.resume}
        onPlayRival={activeRoom.get() ? undefined : id => startTable([id])} />;
      break;
    case 'ring':
      content = ringView ? (
        <Ring
          view={ringView}
          paused={menuOpen || rulesOpen || confirm !== null}
          notice={ring.notice}
          onRetrySave={ring.retrySave}
          onAct={ring.act}
          onNext={() => {
            const next = ring.nextHand();
            if (next?.view.phase === 'match_over') setScreen({ name: 'ring_result' });
          }}
          onEnd={() => {
            const next = ring.endNow();
            if (next?.view.phase === 'match_over') setScreen({ name: 'ring_result' });
          }}
          onMenu={() => setMenuOpen(true)}
        />
      ) : null;
      break;
    case 'ring_result':
      content = ringView?.result ? (
        <RingResult
          view={ringView}
          stats={ring.stats}
          onAgain={() => {
            ring.leaveFinished();
            setScreen({ name: 'home' });
            setTablePickerOpen(true);
          }}
          onHome={() => {
            ring.leaveFinished();
            goHome();
          }}
        />
      ) : null;
      break;
    case 'table':
      content = view ? (
        <Table
          view={view}
          tutorialStep={game.session?.meta.tutorialStep}
          paused={menuOpen || rulesOpen || confirm !== null}
          notice={game.notice}
          onRetrySave={game.retrySave}
          onAct={game.act}
          onNext={onNext}
          onMenu={() => setMenuOpen(true)}
          onTutorialStep={game.setTutorialStep}
          onSkipTutorial={skipTutorial}
        />
      ) : null;
      break;
    case 'result':
      content = view?.result ? (
        <Result
          view={view}
          onRematch={() => {
            track('rematch_clicked', { previous_result: view.result!.outcome, opponent: view.opponent });
            startRealMatch(view.opponent);
          }}
          onHistory={() => {
            track('hand_history_opened', { source: 'result' });
            setScreen({ name: 'hands', matchId: view.match_id, from: 'result' });
          }}
          onHome={() => {
            game.leaveFinished();
            setJustFinished(true);
            goHome();
          }}
        />
      ) : null;
      break;
    case 'duel':
      content = (
        <Duel
          key={screen.invite ?? (screen.byCode ? 'code' : 'host')}
          duel={duel}
          inviteRoomId={screen.invite}
          enterCode={Boolean(screen.byCode)}
          onOpenInvite={openInvite}
          onRules={() => setRulesOpen(true)}
          onOpenTable={openTable}
          onExit={() => {
            platform.clearLaunchRoom();
            duel.reset(Boolean((duel.state.room && duel.state.room.status !== 'closed') || (duel.state.table && duel.state.table.status !== 'closed')));
            setScreen({ name: 'home' });
          }}
        />
      );
      break;
    case 'table_online':
      content = (
        <TableOnline
          key={screen.invite ?? `host-${screen.seats}`}
          duel={duel}
          inviteId={screen.invite}
          seats={screen.seats}
          solo={screen.solo}
          onLocalFallback={screen.solo ? () => { duel.reset(true); startLocalMatch(screen.solo); } : undefined}
          onRules={() => setRulesOpen(true)}
          onExit={() => {
            platform.clearLaunchRoom();
            duel.reset(Boolean((duel.state.room && duel.state.room.status !== 'closed') || (duel.state.table && duel.state.table.status !== 'closed')));
            setScreen({ name: 'home' });
          }}
        />
      );
      break;
    case 'stats':
      content = archive ? (
        <Stats
          stats={storage.loadStats()}
          matches={archive.matches}
          skipped={archive.skipped}
          onBack={goHome}
          onOpenMatch={(m) => {
            track('hand_history_opened', { source: 'stats' });
            setScreen({ name: 'hands', matchId: m.id, from: 'stats' });
          }}
        />
      ) : null;
      break;
    case 'hands': {
      const { matchId, from } = screen;
      const archived = archive?.matches.find((m) => m.id === matchId);
      const subtitle =
        from === 'result' && view?.result
          ? `Итог: ${view.result.final_stacks[0]} : ${view.result.final_stacks[1]}`
          : archived
            ? `${matchLabel(archived)} · ${matchDate(archived)}`
            : undefined;
      content = historyHands ? (
        <History
          title="История раздач"
          subtitle={subtitle}
          hands={historyHands}
          reviewOpponent={from === 'result' ? view?.opponent : archived?.status === 'completed' ? archived.opponent ?? 'alex' : undefined}
          botName={botName(from === 'result' ? view?.opponent : archived?.opponent)}
          onBack={() => setScreen(from === 'result' ? { name: 'result' } : { name: 'stats' })}
          onOpen={(h) => {
            track('hand_replay_opened', { hand_no: h.number, source: from, finished: h.outcome !== null });
            setScreen({ name: 'replay', matchId, hand: h.number, from });
          }}
        />
      ) : null;
      break;
    }
    case 'replay': {
      const { matchId, from } = screen;
      content = replayHand ? (
        <Replay
          hand={replayHand}
          opponent={from === 'result' ? view?.opponent : archive?.matches.find((m) => m.id === matchId)?.opponent}
          load={game.replayHand}
          onClose={({ steps, frames, reachedEnd }) => {
            track('hand_replay_stepped', { steps, frames, reached_end: reachedEnd });
            setScreen({ name: 'hands', matchId, from });
          }}
        />
      ) : null;
      break;
    }
  }

  return (
    <div className="app">
      <div className={screen.name === 'challenges' ? 'column column--challenges' : 'column'} hidden={profileOpen || dailyOpen} inert={profileOpen || dailyOpen}>
        {screen.name === 'table' && view?.kind !== 'tutorial' && <p className="local-mode-note" role="status">Локальная игра · результаты не засчитываются в задачи дня</p>}
        {content}
      </div>
      {profileOpen && !dailyOpen && <ProfileScreen onChallenges={() => { setProfileOpen(false); setScreen({ name: 'challenges' }); }} dailyCount={daily.data ? `${daily.data.completed_count}/${daily.data.total_count}` : undefined} onDaily={() => setDailyOpen(true)} onClose={() => setProfileOpen(false)} onStart={() => { setProfileOpen(false); onStart(); }} />}

      {dailyOpen && <DailyScreen state={daily} onClose={() => setDailyOpen(false)} onPlay={() => {
        setDailyOpen(false); setProfileOpen(false);
        if (screen.name === 'table_online' && duel.state.table?.status === 'finished') duel.tableAgain();
        else if (screen.name === 'duel' && duel.state.room?.status === 'finished') duel.requestRematch();
        else if (screen.name !== 'duel' && screen.name !== 'table_online' && screen.name !== 'table' && screen.name !== 'ring') startRealMatch();
      }} />}
      {daily.notice && <div className="daily-toast" role="status">{daily.notice}</div>}

      {menuOpen && screen.name === 'ring' && ringView && (
        <PauseMenu
          tutorial={false}
          quitLabel="Завершить стол"
          onResume={() => setMenuOpen(false)}
          onRules={() => {
            setMenuOpen(false);
            setRulesOpen(true);
          }}
          onSaveExit={() => {
            ring.saveAndExit();
            goHome();
          }}
          onQuit={() => {
            setMenuOpen(false);
            setConfirm('quit_table');
          }}
        />
      )}

      {confirm === 'quit_table' && (
        <ConfirmDialog
          title="Завершить стол?"
          text="Прогресс этого стола будет удалён. Стол будет учтён как прерванный."
          cancelLabel="Остаться"
          confirmLabel="Завершить"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            ring.abandon();
            goHome();
          }}
        />
      )}

      {tablePickerOpen && (
        <TablePicker
          initial={tableStorage.loadBots()}
          onStart={startTable}
          onClose={() => setTablePickerOpen(false)}
          onCreateOnline={
            canHostOnline
              ? (seats) => {
                  setTablePickerOpen(false);
                  track('duel_opened', { source: seats === 2 ? 'table_duel' : 'table' });
                  setScreen(seats === 2
                    ? { name: 'duel', invite: null }
                    : { name: 'table_online', invite: null, seats });
                }
              : undefined
          }
        />
      )}

      {menuOpen && screen.name !== 'ring' && view && (
        <PauseMenu
          tutorial={view.kind === 'tutorial'}
          onResume={() => setMenuOpen(false)}
          onRules={() => {
            setMenuOpen(false);
            setRulesOpen(true);
          }}
          onSaveExit={() => {
            game.saveAndExit();
            goHome();
          }}
          onQuit={() => {
            setMenuOpen(false);
            if (view.kind === 'tutorial') skipTutorial();
            else setConfirm('quit');
          }}
        />
      )}

      {confirm === 'quit' && (
        <ConfirmDialog
          title="Завершить текущую дуэль?"
          text="Прогресс этого матча будет удалён. Матч будет учтён как прерванный, а не как поражение."
          cancelLabel="Остаться"
          confirmLabel="Завершить"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            game.abandon();
            goHome();
          }}
        />
      )}

      {confirm === 'restart' && (
        <ConfirmDialog
          title="Начать новый матч?"
          text="Сохранённый матч будет удалён и учтён как прерванный."
          cancelLabel="Отмена"
          confirmLabel="Начать заново"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            game.discardSaved();
            startRealMatch();
          }}
        />
      )}

      {pickerOpen && (
        <OpponentPicker
          selected={opponent}
          stats={storage.loadStats()}
          onClose={() => setPickerOpen(false)}
          onSelect={(id) => {
            setOpponent(id);
            storage.saveOpponent(id);
            track('opponent_selected', { opponent: id });
            setPickerOpen(false);
          }}
        />
      )}

      {rulesOpen && (
        <div className="rules-layer">
          <Rules onClose={() => setRulesOpen(false)} />
        </div>
      )}
    </div>
  );
}
