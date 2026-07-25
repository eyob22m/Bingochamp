export interface PaymentAccount {
  id: string;
  label: string;
  method: string;
  account: string;
  name: string;
  visible: boolean;
}

export interface PaymentAccountPublic {
  id: string;
  label: string;
  method: string;
  account: string;
  name: string;
}

export interface LegacyPaymentConfig {
  teleBirr: { account: string; name: string };
  cbe: { account: string; name: string };
}

export function defaultPaymentAccounts(legacy: LegacyPaymentConfig): PaymentAccount[] {
  return [
    {
      id: "pay_telebirr",
      label: "TeleBirr",
      method: "TeleBirr",
      account: legacy.teleBirr.account,
      name: legacy.teleBirr.name,
      visible: true,
    },
    {
      id: "pay_cbe",
      label: "CBE",
      method: "CBE",
      account: legacy.cbe.account,
      name: legacy.cbe.name,
      visible: true,
    },
  ];
}

export function normalizePaymentAccount(raw: Partial<PaymentAccount>, index: number): PaymentAccount {
  return {
    id: raw.id || `pay_${index}_${Date.now()}`,
    label: raw.label?.trim() || raw.method?.trim() || "Payment account",
    method: raw.method?.trim() || "Other",
    account: raw.account?.trim() ?? "",
    name: raw.name?.trim() ?? "",
    visible: raw.visible !== false,
  };
}

export function migratePaymentAccounts(
  raw: { paymentAccounts?: Partial<PaymentAccount>[]; paymentConfig?: LegacyPaymentConfig } | undefined,
  defaults: PaymentAccount[]
): PaymentAccount[] {
  if (Array.isArray(raw?.paymentAccounts) && raw.paymentAccounts.length > 0) {
    return raw.paymentAccounts.map((a, i) => normalizePaymentAccount(a, i));
  }
  if (raw?.paymentConfig) {
    return defaultPaymentAccounts(raw.paymentConfig);
  }
  return defaults.map((a, i) => normalizePaymentAccount(a, i));
}

export function toPlayerPaymentConfig(accounts: PaymentAccount[]) {
  const visible = accounts.filter((a) => a.visible && a.account.trim());
  const teleBirr = visible.find((a) => a.method === "TeleBirr");
  const cbe = visible.find((a) => a.method === "CBE");
  return {
    accounts: visible.map(
      (a): PaymentAccountPublic => ({
        id: a.id,
        label: a.label,
        method: a.method,
        account: a.account,
        name: a.name,
      })
    ),
    teleBirr: teleBirr
      ? { account: teleBirr.account, name: teleBirr.name }
      : { account: "", name: "" },
    cbe: cbe ? { account: cbe.account, name: cbe.name } : { account: "", name: "" },
  };
}

export function visiblePaymentMethods(accounts: PaymentAccount[]): string[] {
  return [...new Set(accounts.filter((a) => a.visible && a.account.trim()).map((a) => a.method))];
}
