import { memo, useMemo, useState } from 'react';
import { Check, Copy, CreditCard, Plus, ShieldCheck, Tag, Trash2, Wallet } from 'lucide-react';
import { PASS_PLANS, PROMO_CATALOG } from '../data/places';
import type { AppSnapshot, CommutePass, LedgerEntry, SavedCard } from '../types/mobility';

interface WalletViewProps {
  riderWalletCents: number;
  savedCards: SavedCard[];
  commutePasses: CommutePass[];
  ledger: LedgerEntry[];
  paymentMode: 'demo' | 'disabled';
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  applySnapshot: (snap: Partial<AppSnapshot>) => void;
}

type LedgerFilter = 'all' | 'rides' | 'topups' | 'payouts';

const formatMoney = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const WalletView = memo(function WalletView({
  riderWalletCents,
  savedCards,
  commutePasses,
  ledger,
  paymentMode,
  apiFetch,
  applySnapshot,
}: WalletViewProps) {
  const [customTopup, setCustomTopup] = useState('25');
  const [topupBusy, setTopupBusy] = useState(false);
  const [passBusy, setPassBusy] = useState<string | null>(null);

  const [addingCard, setAddingCard] = useState(false);
  const [cardBrand, setCardBrand] = useState<SavedCard['brand']>('Visa');
  const [holderName, setHolderName] = useState('');
  const [last4, setLast4] = useState('');
  const [expMonth, setExpMonth] = useState('09');
  const [expYear, setExpYear] = useState('2029');
  const [cardBusy, setCardBusy] = useState(false);

  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [copiedPromo, setCopiedPromo] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const defaultCard = savedCards.find((c) => c.isDefault) ?? savedCards[0] ?? null;

  const handleTopup = async (amountCents: number) => {
    setTopupBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/wallet/topup', {
        method: 'POST',
        body: JSON.stringify({ amountCents, cardId: defaultCard?.id }),
      });
      applySnapshot(data.snapshot);
      setNotice(`Added ${formatMoney(amountCents)} to your VeloWallet.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Top-up failed.');
    } finally {
      setTopupBusy(false);
    }
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setCardBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/wallet/cards', {
        method: 'POST',
        body: JSON.stringify({
          brand: cardBrand,
          holderName,
          last4,
          expMonth: Number(expMonth),
          expYear: Number(expYear),
        }),
      });
      applySnapshot(data.snapshot);
      setHolderName('');
      setLast4('');
      setAddingCard(false);
      setNotice('Payment card saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save card.');
    } finally {
      setCardBusy(false);
    }
  };

  const handleSetDefault = async (cardId: string) => {
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>(
        `/api/wallet/cards/${cardId}/default`,
        { method: 'POST' }
      );
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update default card.');
    }
  };

  const handleRemoveCard = async (cardId: string) => {
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>(`/api/wallet/cards/${cardId}`, {
        method: 'DELETE',
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove card.');
    }
  };

  const handleBuyPass = async (planId: string, method: 'wallet' | 'stripe_card') => {
    setPassBusy(planId);
    setError(null);
    setNotice(null);
    try {
      const data = await apiFetch<{ pass: CommutePass; snapshot: AppSnapshot }>(
        '/api/wallet/passes/buy',
        {
          method: 'POST',
          body: JSON.stringify({ planId, paymentMethod: method }),
        }
      );
      applySnapshot(data.snapshot);
      setNotice(`${data.pass.title} activated (${data.pass.remainingRides} zero-surge rides).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to purchase pass.');
    } finally {
      setPassBusy(null);
    }
  };

  const filteredLedger = useMemo(() => {
    return ledger.filter((entry) => {
      if (ledgerFilter === 'all') return true;
      if (ledgerFilter === 'topups')
        return (
          entry.type === 'wallet_topup' ||
          entry.type === 'guarantee_credit' ||
          entry.type === 'split_credit'
        );
      if (ledgerFilter === 'payouts')
        return (
          entry.type === 'driver_payout' ||
          entry.type === 'driver_withdrawal' ||
          entry.type === 'driver_pass_fee'
        );
      return (
        entry.type === 'card_hold' ||
        entry.type === 'card_capture' ||
        entry.type === 'card_release' ||
        entry.type === 'card_tip' ||
        entry.type === 'wallet_reserve' ||
        entry.type === 'wallet_debit' ||
        entry.type === 'wallet_refund' ||
        entry.type === 'pass_purchase' ||
        entry.type === 'cash_collection'
      );
    });
  }, [ledger, ledgerFilter]);

  const handleCopyPromo = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Clipboard fallback
    }
    setCopiedPromo(code);
    setTimeout(() => setCopiedPromo(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Wallet & Payment Methods</h1>
          <p className="text-xs text-slate-500">
            Manage VeloWallet funds, saved cards, promo offers, and trip charges
          </p>
        </div>
        <div className="text-xs font-semibold text-slate-800">
          {paymentMode === 'demo'
            ? 'Demo only · No real payments'
            : 'Payments disabled · Provider integration required'}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-slate-900 p-5 text-white space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Wallet className="h-4 w-4 text-emerald-400" />
                <span>VeloWallet Cash</span>
              </div>
              {defaultCard && (
                <span className="font-mono text-xs text-slate-400">
                  Source: {defaultCard.brand} ••{defaultCard.last4}
                </span>
              )}
            </div>

            <div className="font-mono text-3xl font-bold tabular-nums">
              {formatMoney(riderWalletCents)}
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-xs text-slate-300">Quick Top-Up</div>
              <div className="grid grid-cols-3 gap-2">
                {[1000, 2500, 5000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={paymentMode === 'disabled' || topupBusy}
                    onClick={() => handleTopup(amt)}
                    className="min-h-[40px] rounded-lg bg-white/10 font-mono text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50 tabular-nums"
                  >
                    +{formatMoney(amt)}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="number"
                  min={5}
                  max={500}
                  value={customTopup}
                  onChange={(e) => setCustomTopup(e.target.value)}
                  className="w-28 rounded-lg border border-white/20 bg-white/10 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-400 focus:border-white focus:outline-none tabular-nums"
                />
                <button
                  type="button"
                  disabled={paymentMode === 'disabled' || topupBusy}
                  onClick={() => handleTopup(Math.round(Number(customTopup) * 100))}
                  className="min-h-[38px] flex-1 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  Add Custom Amount
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Saved Cards</h2>
              <button
                type="button"
                disabled={paymentMode === 'disabled'}
                onClick={() => setAddingCard((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{addingCard ? 'Cancel' : 'Add Card'}</span>
              </button>
            </div>

            {addingCard && (
              <form
                onSubmit={handleAddCard}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
              >
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Network</label>
                    <select
                      value={cardBrand}
                      onChange={(e) => setCardBrand(e.target.value as SavedCard['brand'])}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                    >
                      <option value="Visa">Visa</option>
                      <option value="Mastercard">Mastercard</option>
                      <option value="Amex">Amex</option>
                      <option value="RuPay">RuPay</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Last 4 Digits</label>
                    <input
                      type="text"
                      maxLength={4}
                      required
                      value={last4}
                      onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="4242"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">Cardholder Name</label>
                  <input
                    type="text"
                    required
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder="Aarav Rao"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Exp Month</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      required
                      value={expMonth}
                      onChange={(e) => setExpMonth(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Exp Year</label>
                    <input
                      type="number"
                      min={2026}
                      max={2040}
                      required
                      value={expYear}
                      onChange={(e) => setExpYear(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={paymentMode === 'disabled' || cardBusy}
                  className="min-h-[38px] w-full rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {cardBusy ? 'Saving...' : 'Save Tokenized Card'}
                </button>
              </form>
            )}

            <div className="space-y-2">
              {savedCards.map((card) => (
                <div
                  key={card.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                      <CreditCard className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">
                        {card.brand} •••• {card.last4}
                        {card.isDefault && (
                          <span className="ml-2 text-[11px] font-semibold text-blue-600">
                            · Default
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {card.holderName} · Exp {String(card.expMonth).padStart(2, '0')}/
                        {card.expYear}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!card.isDefault && (
                      <button
                        type="button"
                        disabled={paymentMode === 'disabled'}
                        onClick={() => handleSetDefault(card.id)}
                        className="text-[11px] font-semibold text-blue-600 hover:underline"
                      >
                        Set default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={paymentMode === 'disabled'}
                      aria-label="Remove card"
                      onClick={() => handleRemoveCard(card.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              <span>VeloPass Commute Subscriptions</span>
            </div>

            {commutePasses.length > 0 && (
              <div className="space-y-2">
                {commutePasses.map((pass) => (
                  <div
                    key={pass.id}
                    className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-bold text-blue-950">
                      <span>{pass.title}</span>
                      <span className="font-mono tabular-nums">
                        {pass.remainingRides}/{pass.totalRides} rides left
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-blue-800">
                      Zero surge · Expires{' '}
                      {new Date(pass.expiresAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              {PASS_PLANS.map((plan) => (
                <div
                  key={plan.planId}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900">{plan.title}</div>
                      <div className="text-[11px] text-slate-600">{plan.subtitle}</div>
                    </div>
                    <div className="shrink-0 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatMoney(plan.priceCents)}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={paymentMode === 'disabled' || passBusy === plan.planId}
                      onClick={() => handleBuyPass(plan.planId, 'wallet')}
                      className="rounded-md border border-slate-300 bg-white py-1.5 font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Buy w/ Wallet
                    </button>
                    <button
                      type="button"
                      disabled={paymentMode === 'disabled' || passBusy === plan.planId}
                      onClick={() => handleBuyPass(plan.planId, 'stripe_card')}
                      className="rounded-md bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Buy w/ Card
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Tag className="h-4 w-4 text-blue-600" />
              <span>Available Promos</span>
            </div>
            <div className="space-y-2">
              {PROMO_CATALOG.map((promo) => (
                <div
                  key={promo.code}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-mono font-bold text-slate-900">{promo.code}</div>
                    <div className="text-[11px] text-slate-600">{promo.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyPromo(promo.code)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    {copiedPromo === promo.code ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">Transaction Activity</h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'rides', label: 'Rides' },
                  { id: 'topups', label: 'Top-Ups' },
                  { id: 'payouts', label: 'Payouts' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLedgerFilter(t.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    ledgerFilter === t.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredLedger.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No transactions recorded for this category yet.
              </div>
            ) : (
              filteredLedger.map((entry) => {
                const isCredit =
                  entry.type === 'wallet_topup' ||
                  entry.type === 'wallet_refund' ||
                  entry.type === 'guarantee_credit' ||
                  entry.type === 'split_credit' ||
                  entry.type === 'card_release' ||
                  entry.type === 'driver_payout';
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{entry.description}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {new Date(entry.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        · <span className="uppercase">{entry.status}</span>
                        {entry.stripeObjectId ? ` · ${entry.stripeObjectId}` : ''}
                      </div>
                    </div>
                    <div
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        entry.status === 'voided'
                          ? 'text-slate-400 line-through'
                          : isCredit
                          ? 'text-emerald-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatMoney(entry.amountCents)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
