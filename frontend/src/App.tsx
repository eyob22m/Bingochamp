import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BottomNav } from "./components/BottomNav";
import { TabPanel } from "./components/TabPanel";
import { useGameSocket } from "./hooks/useGameSocket";
import { useProfileStats } from "./hooks/useProfileStats";
import { useTelegram } from "./hooks/useTelegram";
import { useReferral } from "./hooks/useReferral";
import { usePublicRooms } from "./hooks/usePublicRooms";
import { useLeaderboard } from "./hooks/useLeaderboard";
import { useWallet } from "./hooks/useWallet";
import { useLanguage } from "./i18n/LanguageContext";
import { translateServerMessage } from "./i18n/translations";
import { useJackpot } from "./hooks/useJackpot";
import { useBackendDevMode } from "./hooks/useBackendDevMode";
import { useBotLinks } from "./hooks/useBotLinks";
import { usePlayerStatus } from "./hooks/usePlayerStatus";
import { usePerformanceProfile } from "./hooks/usePerformanceProfile";
import { useVoiceCallouts } from "./hooks/useVoiceCallouts";
import { getAdaptivePollMs } from "./lib/network";
import { LiveGameContextProvider } from "./lib/LiveGameContext";
import { usePlatformStatus } from "./lib/PlatformStatusContext";
import { prefetchAppData } from "./lib/prefetch";

import { getInitialProfileSection, getInitialTab, getWalletActionFromUrl, openTelegramBotLink, requestPhoneShare } from "./lib/telegram";
import { fetchPlayerStatus } from "./hooks/usePlayerStatus";
import type { WalletSnapshot } from "./lib/walletApi";
import type { ProfileSection, TabId } from "./types";

import { ProfileScreen } from "./screens/ProfileScreen";
import { WalletScreen } from "./screens/WalletScreen";

const TrendsScreen = lazy(() =>
  import("./screens/TrendsScreen").then((m) => ({ default: m.TrendsScreen }))
);
const JackpotScreen = lazy(() =>
  import("./screens/JackpotScreen").then((m) => ({ default: m.JackpotScreen }))
);
const LobbyScreen = lazy(() =>
  import("./screens/LobbyScreen").then((m) => ({ default: m.LobbyScreen }))
);
const LiveGameScreen = lazy(() =>
  import("./screens/LiveGameScreen").then((m) => ({ default: m.LiveGameScreen }))
);

const AdminDepositsScreen = lazy(() =>
  import("./screens/AdminDepositsScreen").then((m) => ({ default: m.AdminDepositsScreen }))
);

function TabLoader() {
  return (
    <div className="flex flex-1 items-center justify-center bg-surface py-16">
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
    </div>
  );
}

export default function App() {
  if (window.location.hash === "#admin") {
    return (
      <Suspense fallback={<TabLoader />}>
        <AdminDepositsScreen />
      </Suspense>
    );
  }
  return <BingoApp />;
}

function BingoApp() {
  const { lang, t } = useLanguage();
  const { lite: perfLite } = usePerformanceProfile();
  const backendDevMode = useBackendDevMode();
  const { botMenuUrl, registerBotUrl } = useBotLinks();
  const { status: platformStatus } = usePlatformStatus();
  const optimisticWalletDebit = platformStatus.featureFlags?.optimisticWalletDebit !== false;
  const { isTelegram, initData, displayName, roomId: initialRoomId, user, playerId: tgPlayerId } =
    useTelegram();
  const [tab, setTab] = useState<TabId>(() => getInitialTab());
  const [profileSection] = useState<ProfileSection>(() => getInitialProfileSection());
  const walletInitialTab = getWalletActionFromUrl();
  const [autoMode, setAutoMode] = useState(true);
  const [sharePhoneBusy, setSharePhoneBusy] = useState(false);
  const [sharePhoneError, setSharePhoneError] = useState<string | null>(null);
  const [homeRoomId, setHomeRoomId] = useState(
    initialRoomId === "jackpot" ? "lobby" : initialRoomId
  );

  const { rooms: publicRooms } = usePublicRooms(getAdaptivePollMs(20_000), true);

  const gameRoomId = homeRoomId;
  const selectedRoomMeta = publicRooms.find((r) => r.roomId === homeRoomId);

  const game = useGameSocket({
    initData,
    roomId: gameRoomId,
    displayName,
    isTelegram,
    enabled: true,
  });

  const voiceStatus = useVoiceCallouts(game.lastCalled, game.calledNumbers.length, game.claimEffect, {
    roomId: gameRoomId,
    phase: game.phase,
    enabled: game.connected,
  });

  const stake = game.snapshot?.stake ?? selectedRoomMeta?.stake ?? 10;

  const selectRoom = (roomId: string) => {
    if (roomId === homeRoomId) return;
    setHomeRoomId(roomId);
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomId);
    window.history.replaceState({}, "", url);
  };

  const walletPlayerId = tgPlayerId ?? game.playerId ?? "";
  const referralPlayerId = tgPlayerId ?? (game.playerId?.startsWith("tg_") ? game.playerId : null);
  const referral = useReferral(referralPlayerId, initData);
  const playerStatus = usePlayerStatus(initData, isTelegram);
  const leaderboard = useLeaderboard(game.recentWinners, true, game.socket);
  const jackpot = useJackpot(walletPlayerId, true);

  const walletDisplayName = user?.firstName
    ? [user.firstName, user.lastName].filter(Boolean).join(" ")
    : displayName;
  const {
    balance,
    withdrawableBalance,
    withdrawalsUnlocked,
    minDepositToUnlock,
    submitDeposit,
    withdraw,
    transactions,
    pendingDeposits,
    loading: walletLoading,
    totalWon,
    refresh: refreshWallet,
    syncSnapshot,
    adjustLocalBalance,
  } = useWallet(walletPlayerId, walletDisplayName, initData);
  const { recordRound } = useProfileStats(walletPlayerId);
  const statsRecordedRef = useRef<number | null>(null);

  useEffect(() => {
    prefetchAppData(walletPlayerId);
  }, [walletPlayerId]);

  useEffect(() => {
    const socket = game.socket;
    if (!socket) return;
    const onWalletUpdated = (snapshot: WalletSnapshot) => syncSnapshot(snapshot);
    socket.on("wallet:updated", onWalletUpdated);
    return () => {
      socket.off("wallet:updated", onWalletUpdated);
    };
  }, [game.socket, syncSnapshot]);

  useEffect(() => {
    game.bindPickWalletSync?.(syncSnapshot);
    return () => game.bindPickWalletSync?.(null);
  }, [game.bindPickWalletSync, syncSnapshot]);

  useEffect(() => {
    const socket = game.socket;
    if (!socket) return;
    const onJackpotUpdated = () => void jackpot.refresh();
    socket.on("jackpot:updated", onJackpotUpdated);
    return () => {
      socket.off("jackpot:updated", onJackpotUpdated);
    };
  }, [game.socket, jackpot.refresh]);

  useEffect(() => {
    if (!game.endedResult || !game.playerId || game.queued) return;
    if (statsRecordedRef.current === game.roundNumber) return;

    const won = Boolean(
      game.endedResult.winners?.some((w) => w.winnerId === game.playerId) ||
        game.endedResult.winnerId === game.playerId
    );
    const prize =
      game.endedResult.winners?.find((w) => w.winnerId === game.playerId)?.prizeShare ??
      (won ? game.endedResult.prizePool : 0);
    recordRound(won, won ? prize : 0);
    statsRecordedRef.current = game.roundNumber;
  }, [game.endedResult, game.playerId, game.queued, game.roundNumber, recordRound]);

  useEffect(() => {
    if (game.phase === "waiting") {
      statsRecordedRef.current = null;
    }
  }, [game.phase, game.roundNumber]);

  const toggleNumber = useCallback((n: number) => {
    if (isTelegram && playerStatus.registered !== true) {
      game.reportPickBlocked?.(t("registerBannerBody"));
      return;
    }
    // Lobby open + playable balance (total balance / bonus+play, not withdrawable-only).
    if (game.phase !== "waiting") return;
    const maxCards = Math.max(
      1,
      Math.min(4, Math.round(game.snapshot?.maxCardsPerPlayer ?? 4) || 4),
    );
    const selectedCount = game.luckyNumbers.length;
    const alreadySelected = game.luckyNumbers.includes(n);
    if (!alreadySelected && selectedCount >= maxCards) {
      game.reportPickBlocked?.(t("maxCardsReached"));
      return;
    }
    // While wallet is still loading, do not treat balance as 0 — let the server decide.
    if (!alreadySelected && !walletLoading && balance < stake) {
      game.reportPickBlocked?.(
        `${t("walletInsufficient")}. ${stake} ${t("etb")} / ${t("walletStakePerCard").toLowerCase()}.`
      );
      return;
    }
    // Instant optimistic wallet + pending history row; WebSocket wallet:updated confirms.
    // Kill-switch: featureFlags.optimisticWalletDebit (Admin → Settings → Platform).
    const action = game.toggleLuckyNumber(n);
    if (!action) return;
    if (optimisticWalletDebit) {
      adjustLocalBalance(action === "removed" ? stake : -stake, {
        note: action === "added" ? "Card stake" : undefined,
      });
    }
  }, [
    adjustLocalBalance,
    balance,
    game.luckyNumbers,
    game.phase,
    game.reportPickBlocked,
    game.snapshot?.maxCardsPerPlayer,
    game.toggleLuckyNumber,
    isTelegram,
    optimisticWalletDebit,
    playerStatus.registered,
    stake,
    t,
    walletLoading,
  ]);

  const onMaxCardsReached = useCallback(() => {
    game.reportPickBlocked?.(t("maxCardsReached"));
  }, [game.reportPickBlocked, t]);

  const lobbyStatusMessage = game.statusMessage
    ? translateServerMessage(lang, game.statusMessage)
    : undefined;

  const needsRegistration = isTelegram && playerStatus.registered !== true;

  const showHomeReconnecting = tab === "home" && !game.connected && game.snapshot != null;
  const showLobby = game.phase === "waiting";
  const showGame =
    game.phase === "locked" || game.phase === "live" || game.phase === "ended";

  const authError =
    game.authError &&
    !game.authError.includes("Round already started") &&
    !game.authError.toLowerCase().includes("register") &&
    !game.authError.toLowerCase().includes("phone contact")
      ? translateServerMessage(lang, game.authError)
      : null;
  const needsTelegram = Boolean(
    game.authError?.toLowerCase().includes("telegram authentication")
  );

  useEffect(() => {
    if (!isTelegram) return;
    void playerStatus.refresh();
  }, [game.connected, tab, isTelegram, playerStatus.refresh]);

  useEffect(() => {
    if (!isTelegram || playerStatus.registered === true) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void playerStatus.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isTelegram, playerStatus.registered, playerStatus.refresh]);

  const handleSharePhone = async () => {
    if (sharePhoneBusy) return;
    setSharePhoneBusy(true);
    setSharePhoneError(null);

    const openBotRegister = () => openTelegramBotLink(registerBotUrl);

    try {
      const result = await requestPhoneShare();

      if (result.status === "denied") {
        setSharePhoneError(t("sharePhoneDenied"));
        openBotRegister();
        return;
      }

      if (result.status === "error") {
        setSharePhoneError(t("sharePhoneFailed"));
        openBotRegister();
        return;
      }

      if (result.status === "unsupported") {
        openBotRegister();
        return;
      }

      // Shared — bot receives contact; poll until registry catches up.
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 500));
        try {
          const status = await fetchPlayerStatus(initData);
          if (status.registered) {
            await playerStatus.refresh();
            setSharePhoneError(null);
            return;
          }
        } catch {
          /* keep polling */
        }
      }

      setSharePhoneError(t("sharePhonePending"));
      openBotRegister();
    } catch {
      setSharePhoneError(t("sharePhoneFailed"));
      openBotRegister();
    } finally {
      setSharePhoneBusy(false);
    }
  };

  const goToProfile = () => setTab("profile");
  const profileActive = tab === "profile";

  return (
    <LiveGameContextProvider
      phase={game.phase}
      balance={balance}
      stake={stake}
      tab={tab}
    >
      <div className="app-shell relative flex min-h-app max-w-lg flex-col neo-shell">
        {!perfLite && (
          <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
            <div className="mesh-bg absolute inset-0 opacity-100" />
          </div>
        )}

        {!isTelegram && (
          <div className="relative mx-3 mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-1.5 text-center text-[10px] text-amber-200/80">
            {backendDevMode === true
              ? t("browserLocalDev")
              : t("browserNeedsTelegram")}
          </div>
        )}

        {needsRegistration && (
          <div className="pointer-events-none fixed fixed-above-nav left-1/2 z-50 w-full max-w-lg -translate-x-1/2 px-3">
            <div className="pointer-events-auto flex flex-col gap-2 rounded-2xl border border-primary/35 bg-surface-elevated/95 px-4 py-3 shadow-lg">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-heading">{t("registerBannerTitle")}</p>
                  <p className="text-[10px] leading-snug text-muted">{t("registerBannerBody")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSharePhone()}
                  disabled={sharePhoneBusy}
                  className="btn-primary shrink-0 whitespace-nowrap px-4 py-2.5 text-xs font-bold disabled:opacity-60"
                >
                  {sharePhoneBusy ? t("sharePhoneWorking") : t("sharePhone")}
                </button>
              </div>
              {sharePhoneError && (
                <p className="text-[10px] leading-snug text-amber-300/90">{sharePhoneError}</p>
              )}
            </div>
          </div>
        )}

        {tab === "home" && authError && (
          <div className="relative mx-3 mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-center text-xs text-red-300">
            <p>{authError}</p>
            {needsTelegram && (
              <button
                type="button"
                onClick={() => openTelegramBotLink(botMenuUrl)}
                className="mt-2 inline-block rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white"
              >
                {t("openBot")}
              </button>
            )}
          </div>
        )}

        <main
          className={`app-main-tabs relative flex min-h-0 flex-1 flex-col overflow-hidden bg-surface ${needsRegistration ? "pb-28" : ""}`}
        >
          <TabPanel active={tab === "home"}>
            {showHomeReconnecting && (
              <div className="mx-3 mt-2 shrink-0 rounded-lg border border-primary/25 bg-primary/10 px-3 py-1.5 text-center text-[10px] font-medium text-primary">
                {game.statusMessage?.toLowerCase().includes("reconnect")
                  ? game.statusMessage
                  : t("reconnecting")}
              </div>
            )}

            {!game.connected && !game.snapshot && (
              <div className="mx-3 mt-2 shrink-0 rounded-lg border border-primary/20 bg-primary/10 px-3 py-1.5 text-center text-[10px] font-medium text-primary">
                {game.statusMessage || t("reconnecting")}
              </div>
            )}

            {showLobby && (
              <Suspense fallback={<TabLoader />}>
                <LobbyScreen
                displayName={user?.firstName ?? displayName}
                balance={balance}
                stake={stake}
                rooms={publicRooms}
                selectedRoomId={homeRoomId}
                onSelectRoom={selectRoom}
                selectedNumbers={game.luckyNumbers}
                takenNumbers={game.takenNumbers}
                takenNumberSet={game.takenNumberSet}
                lobbyPicks={game.lobbyPicks}
                selfPlayerId={game.playerId}
                cards={game.cards}
                onToggleNumber={toggleNumber}
                onMaxCardsReached={onMaxCardsReached}
                connected={game.connected}
                selectedPlayerCount={game.selectedPlayerCount}
                minPlayers={game.snapshot?.minPlayers ?? 1}
                prizePool={game.prizePool}
                countdownSeconds={game.countdownSeconds}
                roundNumber={game.roundNumber}
                phase={game.phase}
                maxPlayers={game.snapshot?.maxPlayers ?? selectedRoomMeta?.maxPlayers ?? 50}
                maxCardsPerPlayer={game.snapshot?.maxCardsPerPlayer ?? 4}
                jackpotStatus={jackpot.status}
                onProfileClick={goToProfile}
                profileActive={profileActive}
                statusMessage={lobbyStatusMessage}
                walletLoading={walletLoading}
              />
              </Suspense>
            )}

            {showGame && (
              <Suspense fallback={<TabLoader />}>
                <LiveGameScreen
                roundNumber={game.roundNumber}
                balance={balance}
                lastCalled={game.lastCalled}
                calledNumbers={game.calledNumbers}
                cards={game.cards}
                luckyNumbers={game.luckyNumbers}
                isMarked={game.isMarked}
                prizePool={game.prizePool}
                stake={game.snapshot?.stake ?? stake}
                connected={game.connected}
                claimPending={game.claimPending}
                queued={game.queued}
                skippedRound={game.skippedRound}
                eliminated={game.eliminated}
                claimEffect={game.claimEffect}
                phase={game.phase}
                endedResult={game.endedResult}
                statusMessage={game.statusMessage}
                voiceStatus={voiceStatus}
                autoMode={autoMode}
                countdownSeconds={game.countdownSeconds}
                onAutoModeChange={setAutoMode}
                onClaim={game.claimBingo}
                playerId={game.playerId}
                selfDisplayName={
                  user?.firstName
                    ? [user.firstName, user.lastName].filter(Boolean).join(" ")
                    : displayName
                }
                jackpotStatus={jackpot.status}
                onProfileClick={goToProfile}
                profileActive={profileActive}
              />
              </Suspense>
            )}
          </TabPanel>

          <TabPanel active={tab === "jackpot"}>
            <Suspense fallback={<TabLoader />}>
            <JackpotScreen
              playerId={game.playerId ?? tgPlayerId}
              displayName={walletDisplayName}
              balance={balance}
              status={jackpot.status}
              loading={jackpot.loading}
              onRefresh={() => {
                void jackpot.refresh();
                void refreshWallet();
              }}
              onProfileClick={goToProfile}
              profileActive={profileActive}
            />
            </Suspense>
          </TabPanel>

          <TabPanel active={tab === "trends"}>
            <Suspense fallback={<TabLoader />}>
            <TrendsScreen
              winners={leaderboard.winners}
              topPlayers={leaderboard.topPlayers}
              summary={leaderboard.summary}
              connected={game.connected}
              playerId={game.playerId}
              period={leaderboard.period}
              onPeriodChange={leaderboard.setPeriod}
              loading={leaderboard.loading}
              refreshing={leaderboard.refreshing}
              error={leaderboard.error}
              lastUpdated={leaderboard.lastUpdated}
              onRefresh={leaderboard.refresh}
              activeRewards={leaderboard.activeRewards}
              rewardPreviews={leaderboard.rewardPreviews}
              onProfileClick={goToProfile}
              profileActive={profileActive}
            />
            </Suspense>
          </TabPanel>

          <TabPanel active={tab === "wallet"}>
            <WalletScreen
              balance={balance}
              withdrawableBalance={withdrawableBalance}
              withdrawalsUnlocked={withdrawalsUnlocked}
              minDepositToUnlock={minDepositToUnlock}
              transactions={transactions}
              pendingDeposits={pendingDeposits}
              playerName={walletDisplayName}
              registeredPhone={playerStatus.status?.phone}
              initialTab={walletInitialTab ?? undefined}
              onClose={() => setTab("home")}
              onRefresh={() => void refreshWallet()}
              onSubmitDeposit={async (params): Promise<void> => {
                await submitDeposit(params);
              }}
              onWithdraw={withdraw}
              onProfileClick={goToProfile}
              profileActive={profileActive}
            />
          </TabPanel>

          <TabPanel active={tab === "profile"}>
            <ProfileScreen
              displayName={user?.firstName ?? displayName}
              username={user?.username}
              photoUrl={user?.photoUrl}
              playerId={game.playerId ?? tgPlayerId}
              balance={balance}
              totalEarned={totalWon}
              isTelegram={isTelegram}
              initData={initData}
              onProfileClick={goToProfile}
              profileActive={profileActive}
              initialSection={profileSection}
              referralLink={referral.referralLink}
              referralBonusEnabled={referral.referralBonusEnabled}
              referralStats={
                referral.stats
                  ? {
                      inviteCount: referral.stats.inviteCount,
                      totalEarned: referral.stats.totalEarned,
                      pendingInvites: referral.stats.pendingInvites,
                      bonusEtb: referral.stats.bonusEtb,
                      minDepositEtb: referral.stats.minDepositEtb,
                    }
                  : {
                      inviteCount: 0,
                      totalEarned: 0,
                      pendingInvites: 0,
                      bonusEtb: referral.bonusEtb,
                      minDepositEtb: referral.minDepositEtb,
                    }
              }
            />
          </TabPanel>
        </main>

        <BottomNav
          active={tab}
          onChange={setTab}
          profileName={user?.firstName ?? displayName}
          profilePhotoUrl={user?.photoUrl}
        />
      </div>
    </LiveGameContextProvider>
  );
}
