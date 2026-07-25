import { useEffect, useMemo, useRef, useState } from "react";

import { AppHeader } from "../components/AppHeader";
import { useLanguage } from "../i18n/LanguageContext";
import {
  fetchPaymentConfig,
  type DepositRequest,
  type PaymentConfig,
  type WalletTransaction,
} from "../lib/walletApi";
import { usePlatformStatus } from "../lib/PlatformStatusContext";

interface WalletScreenProps {
  balance: number;
  withdrawableBalance: number;
  withdrawalsUnlocked?: boolean;
  minDepositToUnlock?: number;
  transactions: WalletTransaction[];
  pendingDeposits: DepositRequest[];
  playerName: string;
  /** Registered Telegram contact phone — withdrawals are locked to this number. */
  registeredPhone?: string | null;
  initialTab?: WalletTab;
  onClose: () => void;
  onRefresh: () => void;
  onSubmitDeposit: (params: {
    amount: number;
    method: string;
    transactionReference: string;
  }) => Promise<void>;
  onWithdraw: (params: {
    amount: number;
    method: string;
    receiverNumber: string;
  }) => Promise<void>;
  onProfileClick?: () => void;
  profileActive?: boolean;
}

type WalletTab = "deposit" | "withdraw" | "history";

const STAKE_PER_CARD = 10;
const MAX_CARDS = 4;

const PRESETS = [50, 100, 200, 500] as const;

type DepositProvider = "telebirr" | "cbe";

function mapMethodToDepositProvider(method: string): DepositProvider | null {
  if (method === "TeleBirr") return "telebirr";
  if (method === "CBE") return "cbe";
  return null;
}

function looksLikePaymentSms(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    text.length > 40 ||
    text.includes("\n") ||
    lower.includes("received") ||
    lower.includes("etb") ||
    lower.includes("credited") ||
    lower.includes("telebirr") ||
    lower.includes("transaction number") ||
    text.includes("ብር") ||
    text.includes("ተቀብለዋል")
  );
}

function looksLikeBareReference(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  return compact.length <= 24 && !text.includes("\n") && text.split(/\s+/).length <= 2;
}

function isValidBareTxnId(id: string, provider: DepositProvider): boolean {
  if (!id || id.length < 4 || id.length > 24 || /^\d+$/.test(id)) return false;
  if (provider === "telebirr") {
    return (
      /^[A-Z]{2}\d{2}[A-Z0-9]{4,8}$/i.test(id) ||
      /^C[A-Z0-9]{8,24}$/i.test(id) ||
      (id.length >= 4 && id.length <= 24)
    );
  }
  return (
    /^FT\d{5,}[A-Z0-9]*$/i.test(id) ||
    /^[A-Z]{2}\d{5,}[A-Z0-9]*$/i.test(id) ||
    (id.length >= 6 && id.length <= 24)
  );
}

function extractDepositReference(
  raw: string,
  provider: DepositProvider
): { txnId: string; amountEtb?: number; source: "bare_id" | "sms" } | null {
  const text = raw.trim();
  if (!text) return null;

  if (looksLikeBareReference(text)) {
    const id = text.replace(/\s+/g, "").toUpperCase().replace(/[^A-Z0-9]+$/g, "");
    if (isValidBareTxnId(id, provider)) {
      return { txnId: id, source: "bare_id" };
    }
  }

  const amountPatterns = [
    /\([^)]+\)\s+([\d,]+(?:\.\d{1,2})?)\s*ብር/u,
    /(?:you have )?received\s+(?:a\s+transfer\s+of\s+)?ETB\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:you have )?received\s+(?:ETB\s+)?([\d,]+(?:\.\d{1,2})?)\s+birr\b/i,
    /credited\s+with\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:is\s+)?credited/i,
    /(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  ];
  let amountEtb: number | undefined;
  for (const pattern of amountPatterns) {
    const match = pattern.exec(text);
    if (!match?.[1]) continue;
    const value = Number(match[1].replace(/,/g, ""));
    if (Number.isFinite(value) && value > 0) {
      amountEtb = Math.round(value);
      break;
    }
  }

  const txnPatterns =
    provider === "telebirr"
      ? [
          /የሂሳብ\s+እንቅስቃሴ\s+ቁጥርዎ\s+([A-Z0-9]{4,})/u,
          /(?:your\s+)?transaction\s+number\s+is\s*([A-Z0-9]{4,})/i,
          /transaction\s+number[:\s]+([A-Z0-9]{4,})/i,
          /transactioninfo\.ethiotelecom\.et\/receipt\/([A-Z0-9]{4,})/i,
          /\b(C[A-Z0-9]{8,24})\b/i,
          /\b([A-Z]{2}\d{2}[A-Z0-9]{4,8})\b/,
        ]
      : [
          /(?:ref(?:erence)?|txn(?:\s*id)?)[:\s\-#]*([A-Z0-9]{6,})/i,
          /\b(FT\d{5,}[A-Z0-9]*)\b/i,
          /\b([A-Z]{2}\d{5,}[A-Z0-9]*)\b/,
        ];

  for (const pattern of txnPatterns) {
    const match = pattern.exec(text);
    if (!match?.[1]) continue;
    const txnId = match[1].trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
    if (txnId.length >= 4) {
      return { txnId, amountEtb, source: "sms" };
    }
  }

  return null;
}

function methodStyle(method: string) {
  if (method === "TeleBirr") {
    return { color: "from-emerald-500/20 to-green-600/10", abbr: "TB" };
  }
  if (method === "CBE") {
    return { color: "from-sky-500/20 to-blue-600/10", abbr: "CBE" };
  }
  return { color: "from-amber-500/20 to-orange-600/10", abbr: method.slice(0, 3).toUpperCase() };
}

function formatDate(ts: number, locale: string) {
  return new Intl.DateTimeFormat(locale === "am" ? "am-ET" : "en-ET", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function txLabel(tx: WalletTransaction, t: (k: import("../i18n/translations").TranslationKey) => string) {
  if (tx.type === "deposit") return t("walletDeposit");
  if (tx.type === "deposit_bonus") return t("walletDepositBonus");
  if (tx.type === "referral_bonus") return t("walletReferralBonus");
  if (tx.type === "withdraw") return t("walletWithdraw");
  if (tx.type === "game_win") return t("walletGameWin");
  if (tx.type === "jackpot_prize") return t("walletJackpotPrize");
  if (tx.type === "jackpot_entry") return t("walletJackpotEntry");
  return t("walletGameLoss");
}

function isWalletCredit(tx: WalletTransaction): boolean {
  return (
    tx.type === "deposit" ||
    tx.type === "deposit_bonus" ||
    tx.type === "referral_bonus" ||
    tx.type === "game_win" ||
    tx.type === "jackpot_prize"
  );
}

function txStatusLabel(
  status: WalletTransaction["status"],
  t: (k: import("../i18n/translations").TranslationKey) => string
) {
  if (status === "pending") return t("walletStatusPending");
  if (status === "approved") return t("walletStatusApproved");
  if (status === "rejected") return t("walletStatusRejected");
  return null;
}

export function WalletScreen({
  balance,
  withdrawableBalance,
  withdrawalsUnlocked = true,
  minDepositToUnlock = 100,
  transactions,
  pendingDeposits,
  registeredPhone,
  initialTab,
  onClose,
  onRefresh,
  onSubmitDeposit,
  onWithdraw,
  onProfileClick,
  profileActive,
}: WalletScreenProps) {
  const { t, lang } = useLanguage();
  const [tab, setTab] = useState<WalletTab>(initialTab ?? "deposit");
  const [amount, setAmount] = useState(100);
  const [customAmount, setCustomAmount] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [transactionReference, setTransactionReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);
  const [receiverNumber, setReceiverNumber] = useState(() => registeredPhone?.trim() ?? "");
  const [depositBonusPercent, setDepositBonusPercent] = useState(0);
  const [depositBonusMinAmount, setDepositBonusMinAmount] = useState(0);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { status: platformStatus } = usePlatformStatus();

  useEffect(() => {
    const phone = registeredPhone?.trim() ?? "";
    if (phone) setReceiverNumber(phone);
  }, [registeredPhone]);

  useEffect(() => {
    void fetchPaymentConfig().then(setPaymentConfig).catch(() => setPaymentConfig(null));
  }, []);

  useEffect(() => {
    if (platformStatus.depositBonusEnabled && platformStatus.depositBonusPercent > 0) {
      setDepositBonusPercent(platformStatus.depositBonusPercent);
      setDepositBonusMinAmount(platformStatus.depositBonusMinAmount ?? 0);
    } else {
      setDepositBonusPercent(0);
    }
  }, [
    platformStatus.depositBonusEnabled,
    platformStatus.depositBonusPercent,
    platformStatus.depositBonusMinAmount,
  ]);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const paymentAccounts = paymentConfig?.accounts ?? [];

  const withdrawMethodOptions = useMemo(() => {
    const byMethod = new Map<string, (typeof paymentAccounts)[number]>();
    for (const acct of paymentAccounts) {
      if (!byMethod.has(acct.method)) byMethod.set(acct.method, acct);
    }
    return [...byMethod.values()];
  }, [paymentAccounts]);

  useEffect(() => {
    if (paymentAccounts.length === 0) return;
    if (!paymentAccounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId(paymentAccounts[0].id);
    }
  }, [paymentAccounts, selectedAccountId]);

  const selectedAccount =
    paymentAccounts.find((a) => a.id === selectedAccountId) ?? paymentAccounts[0] ?? null;
  const method = selectedAccount?.method ?? "";
  const methodLabel = selectedAccount?.label ?? method;

  const parsedCustom = Number(customAmount);
  const effectiveAmount =
    customAmount.trim() && Number.isFinite(parsedCustom) && parsedCustom > 0
      ? Math.round(parsedCustom)
      : amount;

  const balanceAfterDeposit = balance + effectiveAmount;
  const depositQualifiesForBonus =
    depositBonusPercent > 0 &&
    (depositBonusMinAmount <= 0 || effectiveAmount >= depositBonusMinAmount);
  const depositBonusAmount = depositQualifiesForBonus
    ? Math.round(effectiveAmount * depositBonusPercent) / 100
    : 0;
  const balanceAfterBonus = balanceAfterDeposit + depositBonusAmount;
  const cardsAfterDeposit = Math.min(
    MAX_CARDS,
    Math.floor(balanceAfterBonus / STAKE_PER_CARD)
  );
  const playableCards = Math.min(MAX_CARDS, Math.floor(balance / STAKE_PER_CARD));
  const maxRoundCost = STAKE_PER_CARD * MAX_CARDS;
  const lastTx = transactions[0] ?? null;
  const minWithdraw = 50;
  const withdrawLocked = !withdrawalsUnlocked && minDepositToUnlock > 0;
  const lockBonusPercent =
    depositBonusPercent > 0 ? Math.round(depositBonusPercent) : 30;
  const canWithdraw =
    !withdrawLocked &&
    withdrawableBalance >= effectiveAmount &&
    effectiveAmount >= minWithdraw;

  const claimBonusAndCashOut = () => {
    const claimAmount = Math.max(10, Math.round(minDepositToUnlock) || 100);
    setAmount(claimAmount);
    setCustomAmount(String(claimAmount));
    setTab("deposit");
    setStatus("idle");
    setMessage("");
  };

  const copyAccountNumber = async (account: string, accountId: string) => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = account;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopiedAccountId(accountId);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopiedAccountId(null), 2000);
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setTransactionReference(text.trim());
    } catch {
      setStatus("error");
      setMessage(t("walletPasteClipboard"));
    }
  };

  const paymentAccountList = paymentAccounts.length > 0 && (
    <div className="space-y-2">
      <p className="text-[9px] font-bold uppercase tracking-wider text-subtle">
        {t("walletPayTo")}
      </p>
      {paymentAccounts.map((acct) => {
        const selected = selectedAccountId === acct.id;
        const style = methodStyle(acct.method);
        return (
          <div
            key={acct.id}
            role="button"
            tabIndex={0}
            onClick={() => setSelectedAccountId(acct.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSelectedAccountId(acct.id);
              }
            }}
            className={`w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition ${
              selected
                ? "border-primary/40 bg-primary/10 ring-1 ring-primary/25"
                : "border-border bg-surface-muted/50 hover:border-primary/25"
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br text-[9px] font-black ${style.color}`}
              >
                {style.abbr}
              </span>
              <span className={`text-[10px] font-bold ${selected ? "text-primary" : "text-fg"}`}>
                {acct.label}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <p className="min-w-0 text-sm font-black tabular-nums text-heading">{acct.account}</p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void copyAccountNumber(acct.account, acct.id);
                }}
                className={`shrink-0 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition ${
                  copiedAccountId === acct.id
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/20"
                }`}
                aria-label={t("walletCopyNumber")}
              >
                {copiedAccountId === acct.id ? t("walletCopied") : t("walletCopyNumber")}
              </button>
            </div>
            <p className="mt-0.5 text-[10px] text-muted">{acct.name}</p>
          </div>
        );
      })}
    </div>
  );

  const tabs: { id: WalletTab; label: string }[] = [
    { id: "deposit", label: t("walletDeposit") },
    { id: "withdraw", label: t("walletWithdraw") },
    { id: "history", label: t("walletHistory") },
  ];

  const recentSummary = useMemo(() => {
    const deposits = transactions
      .filter((tx) => tx.type === "deposit" && tx.status === "approved")
      .reduce((sum, tx) => sum + tx.amount + (tx.bonus ?? 0), 0);
    const withdrawals = transactions
      .filter((tx) => tx.type === "withdraw")
      .reduce((sum, tx) => sum + tx.amount, 0);
    return { deposits, withdrawals };
  }, [transactions]);

  const selectPreset = (value: number) => {
    setAmount(value);
    setCustomAmount("");
  };

  const handleConfirm = async () => {
    if (effectiveAmount < 10) {
      setStatus("error");
      setMessage(t("walletMinAmount"));
      return;
    }

    if (tab === "deposit") {
      if (!method) {
        setStatus("error");
        setMessage(t("depositFailed"));
        return;
      }
      const txRef = transactionReference.trim();
      if (!txRef) {
        setStatus("error");
        setMessage(t("walletTxRefRequired"));
        return;
      }

      const provider = mapMethodToDepositProvider(method);
      if (provider) {
        const parsed = extractDepositReference(txRef, provider);
        if (!parsed) {
          setStatus("error");
          setMessage(
            looksLikePaymentSms(txRef) ? t("walletErrSmsNotRecognized") : t("walletErrTxnNotFound")
          );
          return;
        }
        if (parsed.amountEtb !== undefined && parsed.source === "sms") {
          if (Math.abs(parsed.amountEtb - effectiveAmount) > 0) {
            setStatus("error");
            setMessage(t("walletErrAmountMismatch"));
            return;
          }
        }
      }

      setSubmitting(true);
      try {
        await onSubmitDeposit({
          amount: effectiveAmount,
          method,
          transactionReference: txRef,
        });
        setTransactionReference("");
        onRefresh();
        setStatus("success");
        setMessage(t("depositPending"));
        setTimeout(() => {
          setStatus("idle");
          setMessage("");
        }, 2500);
      } catch (err) {
        setStatus("error");
        const errMsg = err instanceof Error ? err.message : t("depositFailed");
        if (errMsg.includes("already been used")) {
          setMessage(t("walletErrDuplicateTxn"));
        } else if (errMsg.includes("SMS not recognized")) {
          setMessage(t("walletErrSmsNotRecognized"));
        } else if (errMsg.includes("Transaction ID not found")) {
          setMessage(t("walletErrTxnNotFound"));
        } else if (errMsg.includes("Amount mismatch") || errMsg.includes("amount")) {
          setMessage(t("walletErrAmountMismatch"));
        } else {
          setMessage(errMsg);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!canWithdraw) {
      setStatus("error");
      setMessage(
        withdrawLocked
          ? t("walletWinningsLockedTitle")
          : withdrawableBalance < minWithdraw
            ? t("walletNoWithdrawable")
            : t("walletInsufficientWithdrawable")
      );
      return;
    }

    const lockedPhone = registeredPhone?.trim() ?? "";
    if (!lockedPhone) {
      setStatus("error");
      setMessage(t("walletRegisteredPhoneRequired"));
      return;
    }

    setSubmitting(true);
    try {
      await onWithdraw({ amount: effectiveAmount, method, receiverNumber: lockedPhone });
      onRefresh();
      setStatus("success");
      setMessage(t("withdrawSuccess"));
      setTimeout(() => {
        setStatus("idle");
        setMessage("");
        onClose();
      }, 1400);
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : t("walletInsufficientWithdrawable"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-col pb-28">
      <AppHeader onProfileClick={onProfileClick} profileActive={profileActive} />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-2">
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-wide text-muted">{t("wallet")}</p>
            <p className="mt-0.5 text-2xl font-black tabular-nums leading-none text-primary drop-shadow-[0_0_8px_rgba(34,211,238,0.4)]">
              {balance.toFixed(2)}
              <span className="ml-1 text-sm font-bold text-primary/70">{t("etb")}</span>
            </p>
            <p className="mt-0.5 text-[9px] text-subtle">{t("walletAvailable")}</p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[8px] font-bold uppercase tracking-wide text-muted">{t("walletTotalIn")}</p>
            <p className="text-sm font-black tabular-nums text-emerald-400">
              +{recentSummary.deposits.toFixed(0)} {t("etb")}
            </p>
            <p className="mt-1.5 text-[8px] font-bold uppercase tracking-wide text-muted">{t("walletTotalOut")}</p>
            <p className="text-sm font-black tabular-nums text-red-400">
              -{recentSummary.withdrawals.toFixed(0)} {t("etb")}
            </p>
          </div>
        </div>

        {pendingDeposits.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2">
            <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
              {t("walletPendingCount", { n: pendingDeposits.length })}
            </p>
          </div>
        )}

        <div className="mb-4 flex shrink-0 rounded-full neo-pill p-0.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setStatus("idle");
                setMessage("");
              }}
              className={`flex-1 rounded-full px-2 py-1.5 text-[10px] font-black uppercase tracking-wide transition ${
                tab === item.id
                  ? "bg-primary/20 text-primary shadow-[0_0_12px_rgba(34,211,238,0.2)]"
                  : "text-muted"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "history" ? (
            <div className="space-y-2">
              {transactions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border py-12 text-center">
                  <p className="text-3xl">📭</p>
                  <p className="mt-2 text-sm font-semibold text-muted">
                    {t("walletNoHistory")}
                  </p>
                </div>
              ) : (
                transactions.map((tx) => {
                  const statusLabel = txStatusLabel(tx.status, t);
                  const isCredit = isWalletCredit(tx);
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center gap-3 rounded-2xl app-inset px-3 py-3"
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${
                          isCredit
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {isCredit ? "↓" : "↑"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-heading">{txLabel(tx, t)}</p>
                        <p className="text-[10px] text-subtle">
                          {tx.method ? `${tx.method} · ` : ""}
                          {tx.note ? `${tx.note} · ` : ""}
                          {formatDate(tx.createdAt, lang)}
                        </p>
                        {statusLabel && (
                          <p
                            className={`mt-0.5 text-[10px] font-bold ${
                              tx.status === "pending"
                                ? "text-amber-400"
                                : tx.status === "rejected"
                                  ? "text-red-400"
                                  : "text-emerald-400"
                            }`}
                          >
                            {statusLabel}
                          </p>
                        )}
                      </div>
                      <p
                        className={`shrink-0 text-sm font-black tabular-nums ${
                          isCredit ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {isCredit ? "+" : "-"}
                        {(tx.amount + (tx.bonus ?? 0)).toFixed(0)} {t("etb")}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-3 gap-1 text-center">
                <div>
                  <p className="text-[8px] font-bold uppercase tracking-wide text-muted">
                    {t("walletStakePerCard")}
                  </p>
                  <p className="text-sm font-black tabular-nums leading-tight text-primary">
                    {STAKE_PER_CARD} {t("etb")}
                  </p>
                </div>
                <div>
                  <p className="text-[8px] font-bold uppercase tracking-wide text-muted">
                    {t("walletMaxRound")}
                  </p>
                  <p className="text-sm font-black tabular-nums leading-tight text-accent">
                    {maxRoundCost} {t("etb")}
                  </p>
                </div>
                <div>
                  <p className="text-[8px] font-bold uppercase tracking-wide text-muted">
                    {t("walletCanPlay")}
                  </p>
                  <p className="text-sm font-black tabular-nums leading-tight text-heading">
                    {playableCards}/{MAX_CARDS}
                  </p>
                </div>
              </div>

              <div className="mb-4 app-panel px-3 py-2.5">
                <p className="text-[11px] leading-relaxed text-muted">{t("walletPlayHint")}</p>
              </div>

              {lastTx && (
                <button
                  type="button"
                  onClick={() => setTab("history")}
                  className="mb-4 flex w-full items-center gap-3 app-panel px-3 py-2.5 text-left transition hover:border-primary/20"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm ${
                      isWalletCredit(lastTx)
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-red-500/15 text-red-400"
                    }`}
                  >
                    {isWalletCredit(lastTx) ? "↓" : "↑"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">
                      {t("walletLastTx")}
                    </p>
                    <p className="truncate text-xs text-fg">
                      {lastTx.method ? `${lastTx.method} · ` : ""}
                      {formatDate(lastTx.createdAt, lang)}
                    </p>
                  </div>
                </button>
              )}

              {tab === "deposit" && (
                <>
                  {depositBonusPercent > 0 && (
                    <div className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5 text-center text-xs font-semibold text-emerald-300">
                      {depositBonusMinAmount > 0
                        ? t("walletDepositBonusActive", {
                            percent: depositBonusPercent,
                            min: depositBonusMinAmount,
                          })
                        : t("walletDepositBonusActiveAny", { percent: depositBonusPercent })}
                    </div>
                  )}
                  <div className="mb-4 app-panel p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-primary/80">
                      {t("walletDepositSteps")}
                    </p>
                    <ol className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-fg">
                      <li>1. {t("walletStepTransfer", { amount: effectiveAmount, method: methodLabel })}</li>
                      <li>2. {t("walletStepTxRef")}</li>
                      <li>3. {t("walletStepSubmit")}</li>
                    </ol>
                    {paymentAccounts.length > 0 ? (
                      <div className="mt-3">{paymentAccountList}</div>
                    ) : (
                      <p className="mt-3 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-subtle">
                        {t("depositFailed")}
                      </p>
                    )}
                    <p className="mt-2 text-[10px] leading-relaxed text-muted">
                      {t("walletManualReview")}
                    </p>
                  </div>

                  <div className="mb-4 app-panel p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">
                      {t("walletAfterApproval")}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[9px] uppercase tracking-wider text-subtle">
                          {t("walletAfterDeposit")}
                        </p>
                        <p className="mt-0.5 text-sm font-black tabular-nums text-heading">
                          {balanceAfterBonus.toFixed(2)} {t("etb")}
                        </p>
                        {depositBonusAmount > 0 && (
                          <p className="text-[9px] text-emerald-400">
                            +{depositBonusAmount.toFixed(2)} {t("walletDepositBonus").toLowerCase()}
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-[9px] uppercase tracking-wider text-subtle">
                          {t("walletCardsAfter")}
                        </p>
                        <p className="mt-0.5 text-sm font-black text-primary">
                          {cardsAfterDeposit}/{MAX_CARDS}
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {tab === "withdraw" && (
                <div className="mb-4 app-panel p-3">
                  {withdrawLocked ? (
                    <div className="space-y-3">
                      <p className="text-sm font-black text-heading">
                        {t("walletWinningsLockedTitle")}
                      </p>
                      <p className="text-[12px] leading-relaxed text-muted">
                        {t("walletWinningsLockedBody").replace(
                          "{amount}",
                          String(Math.round(withdrawableBalance))
                        )}
                      </p>
                      <p className="text-[12px] font-semibold leading-relaxed text-primary">
                        {t("walletWinningsLockedBonus").replace(
                          "{percent}",
                          String(lockBonusPercent)
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={claimBonusAndCashOut}
                        className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-3 text-[12px] font-black uppercase tracking-wide text-white shadow-md transition hover:brightness-105 active:scale-[0.98]"
                      >
                        {t("walletClaimBonusCashOut")}
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">
                        {t("walletWithdrawInfo")}
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                        {t("walletWithdrawNote")}
                      </p>
                      <p className="mt-2 text-xs font-bold text-heading">
                        {t("walletMinWithdraw")}: {minWithdraw} {t("etb")}
                      </p>
                      {withdrawMethodOptions.length > 0 && (
                        <div className="mt-3">
                          <p className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-subtle">
                            {t("paymentMethod")}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {withdrawMethodOptions.map((acct) => {
                              const selected = selectedAccountId === acct.id;
                              const style = methodStyle(acct.method);
                              return (
                                <button
                                  key={acct.id}
                                  type="button"
                                  onClick={() => setSelectedAccountId(acct.id)}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                                    selected
                                      ? "border-primary/40 bg-primary/10 text-primary"
                                      : "border-border bg-surface-elevated text-heading hover:border-primary/25"
                                  }`}
                                >
                                  <span
                                    className={`flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br text-[8px] font-black ${style.color}`}
                                  >
                                    {style.abbr}
                                  </span>
                                  {acct.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div className="mt-3">
                        <label className="mb-1.5 block text-[9px] font-bold uppercase tracking-wider text-subtle">
                          {t("walletReceiverNumber")}
                        </label>
                        <div className="flex items-center gap-2 app-input px-3 py-2.5 opacity-90">
                          <input
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            readOnly
                            placeholder={t("walletReceiverPlaceholder")}
                            value={receiverNumber}
                            className="min-w-0 flex-1 cursor-default bg-transparent text-sm font-bold text-heading outline-none placeholder:text-subtle"
                          />
                        </div>
                        <p className="mt-1.5 text-[10px] leading-snug text-muted">
                          {t("walletReceiverLockedNote")}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              )}

              {!withdrawLocked || tab === "deposit" ? (
                <>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-subtle">
                {t("selectAmount")}
              </p>
              <div className="mb-3 grid grid-cols-4 gap-2">
                {PRESETS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => selectPreset(value)}
                    className={`rounded-xl py-2.5 text-sm font-black transition ${
                      effectiveAmount === value && !customAmount.trim()
                        ? "bg-primary/15 text-primary ring-1 ring-primary/40"
                        : "border border-border bg-surface-elevated text-heading hover:border-primary/25"
                    }`}
                  >
                    {value}
                  </button>
                ))}
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-base font-bold uppercase tracking-wider text-subtle">
                  {t("walletCustomAmount")}
                </label>
                <div className="flex items-center gap-2 app-input px-3 py-3 focus-within:border-primary/30">
                  <input
                    type="number"
                    min={10}
                    step={1}
                    inputMode="numeric"
                    placeholder={t("walletAmountPlaceholder")}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent text-lg font-bold text-heading outline-none placeholder:text-subtle"
                  />
                  <span className="text-base font-bold text-primary/70">{t("etb")}</span>
                </div>
              </div>

              {tab === "deposit" && (
                <div className="mb-4">
                  <label className="mb-1.5 block text-base font-bold uppercase tracking-wider text-subtle">
                    {t("walletTxRef")}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={transactionReference}
                      onChange={(e) => setTransactionReference(e.target.value)}
                      placeholder={t("walletTxRefPlaceholder")}
                      className="app-input min-w-0 flex-1 px-3 py-3 text-lg font-semibold"
                      autoComplete="off"
                      inputMode="text"
                    />
                    <button
                      type="button"
                      onClick={() => void pasteFromClipboard()}
                      className="shrink-0 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/20"
                    >
                      {t("walletPasteClipboard")}
                    </button>
                  </div>
                  <p className="mt-1.5 text-sm text-subtle">{t("walletTxRefHint")}</p>
                </div>
              )}

              <div className="mb-4 app-panel px-3 py-3">
                <div className="flex justify-between text-xs text-muted">
                  <span>{t("walletAmount")}</span>
                  <span className="font-bold text-heading">
                    {effectiveAmount} {t("etb")}
                  </span>
                </div>
                {tab === "deposit" && (
                  <div className="mt-2 border-t border-border-faint pt-2">
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold text-fg">{t("walletAfterApproval")}</span>
                      <span className="font-black text-primary">
                        +{depositBonusAmount > 0
                          ? (effectiveAmount + depositBonusAmount).toFixed(2)
                          : effectiveAmount}{" "}
                        {t("etb")}
                      </span>
                    </div>
                    {depositBonusAmount > 0 && (
                      <p className="mt-1 text-right text-[9px] text-emerald-400">
                        {effectiveAmount} {t("etb")} + {depositBonusAmount.toFixed(2)}{" "}
                        {t("walletDepositBonus").toLowerCase()}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {message && (
                <p
                  className={`mb-3 text-center text-xs font-semibold ${
                    status === "error" ? "text-red-400" : "text-emerald-400"
                  }`}
                >
                  {message}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={status === "success" || submitting}
                className={`mb-2 w-full rounded-2xl py-4 text-sm font-black transition ${
                  status === "success"
                    ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                    : status === "error"
                      ? "bg-red-500/15 text-red-600 ring-1 ring-red-500/30 dark:text-red-300"
                      : submitting
                        ? "bg-primary/20 text-primary/70"
                        : "btn-primary py-4"
                }`}
              >
                {submitting
                  ? t("walletSubmitting")
                  : status === "success"
                    ? `✓ ${message}`
                    : tab === "deposit"
                      ? t("submitDepositRequest")
                      : `${t("confirmWithdraw")} — ${effectiveAmount} ${t("etb")}`}
              </button>
                </>
              ) : null}
            </>
          )}
      </div>
    </div>
  );
}