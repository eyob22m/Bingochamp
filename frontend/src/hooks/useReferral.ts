import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  attachReferral,
  fetchReferralStats,
  type ReferralStats,
} from "../lib/walletApi";
import {
  buildReferralLink,
  clearStashedReferralCode,
  getReferralCodeFromTelegram,
  stashReferralCode,
} from "../lib/telegram";
import { useBotLinks } from "./useBotLinks";

export function useReferral(playerId: string | null, initData = "") {
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachedRef = useRef(false);
  const { username: botUsername, miniAppShortName } = useBotLinks();

  const referralCode = useMemo(
    () => (playerId ? playerId.replace(/^tg_/, "ref_") : null),
    [playerId]
  );

  const referralLink = useMemo(
    () =>
      referralCode && botUsername
        ? buildReferralLink(referralCode, botUsername, miniAppShortName || undefined)
        : "",
    [referralCode, botUsername, miniAppShortName]
  );

  const pendingReferralCode = useMemo(() => getReferralCodeFromTelegram(), []);

  const refreshStats = useCallback(async () => {
    if (!playerId) return;
    try {
      const data = await fetchReferralStats(playerId);
      setStats(data);
    } catch {
      setStats(null);
    }
  }, [playerId]);

  const tryAttachReferral = useCallback(async () => {
    if (!playerId || attachedRef.current) return;

    const code = getReferralCodeFromTelegram();
    if (!code) return;

    stashReferralCode(code);

    try {
      await attachReferral(playerId, code, initData || undefined);
      attachedRef.current = true;
      clearStashedReferralCode();
      setAttachError(null);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Referral link invalid");
    } finally {
      void refreshStats();
    }
  }, [playerId, initData, refreshStats]);

  useEffect(() => {
    if (!playerId) return;

    const code = getReferralCodeFromTelegram();
    if (code) stashReferralCode(code);

    void tryAttachReferral();
  }, [playerId, tryAttachReferral]);

  useEffect(() => {
    if (!playerId) return;

    const onVisible = () => {
      void tryAttachReferral();
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [playerId, tryAttachReferral]);

  useEffect(() => {
    if (!playerId) return;
    if (!getReferralCodeFromTelegram() && !attachedRef.current) {
      void refreshStats();
    }
  }, [playerId, refreshStats]);

  return {
    referralCode,
    referralLink,
    pendingReferralCode,
    stats,
    attachError,
    refreshStats,
    tryAttachReferral,
    bonusEtb: stats?.bonusEtb ?? 50,
    minDepositEtb: stats?.minDepositEtb ?? 50,
    referralBonusEnabled: stats?.referralBonusEnabled !== false,
  };
}
