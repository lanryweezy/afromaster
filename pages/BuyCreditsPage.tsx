import React, { useState } from 'react';
import Button from '../components/Button';
import PaystackCheckoutModal from '../components/PaystackCheckoutModal';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, PaymentTransaction } from '../types';
import {
  CREDIT_PLANS,
  CreditPlan,
  SupportedCurrency,
  formatPlanPrice,
  formatPerTrackPrice,
} from '../services/paymentService';
import { IconCheckCircle } from '../constants';
import { buildWhatsAppSupportUrl } from '../utils/supportLinks';
import pricingBackdropImg from '../src/assets/images/pricing-studio-backdrop.webp';

const BuyCreditsPage: React.FC = () => {
  const { setCurrentPage, user, credits, transactions, recordPurchase } = useAppContext();
  const [currency, setCurrency] = useState<SupportedCurrency>('NGN');
  const [activePlan, setActivePlan] = useState<CreditPlan | null>(null);
  const [lastReceipt, setLastReceipt] = useState<PaymentTransaction | null>(null);

  const handlePaymentComplete = (txn: PaymentTransaction, plan: CreditPlan) => {
    recordPurchase(txn, plan.tierGrant, plan.billingCycle);
    setLastReceipt(txn);
    setActivePlan(null);
  };

  return (
    <div className="max-w-5xl mx-auto">
      <div className="relative overflow-hidden rounded-2xl border border-hairline mb-8">
        <img
          src={pricingBackdropImg}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center scale-105 blur-md"
        />
        <div className="absolute inset-0 bg-[#141413]/52" />

        <div className="relative z-10 p-5 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h1 className="text-2xl sm:text-3xl font-heading font-bold !text-white">
                Buy Credits
              </h1>
              <p className="text-sm !text-stone-200 mt-1">
                No subscriptions. Buy credits once and use them whenever you release.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
              <div className="px-3 py-1.5 rounded-lg bg-white/95 backdrop-blur-md border border-white/60 text-xs font-mono text-stone-700">
                Balance: <span className="text-[#141413] font-semibold tabular-nums">{credits}</span>{' '}
                {credits === 1 ? 'credit' : 'credits'}
              </div>
              <div className="inline-flex rounded-lg bg-white/95 backdrop-blur-md border border-white/60 p-1">
                {(['NGN', 'USD'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCurrency(c)}
                    className={`px-3 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                      currency === c ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                    }`}
                  >
                    {c === 'NGN' ? '₦ NGN' : '$ USD'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Checkout Success Receipt Banner */}
          {lastReceipt && (
            <div className="mb-6 p-4 rounded-xl bg-emerald-50/95 backdrop-blur-md border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-emerald-900">
                <IconCheckCircle className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Payment confirmed: {lastReceipt.creditsAdded} credits added ({lastReceipt.amountFormatted})
                  </p>
                  <p className="font-mono text-[11px] text-emerald-800/80 mt-0.5">
                    Ref: {lastReceipt.reference}
                  </p>
                </div>
              </div>
              <Button size="sm" variant="primary" onClick={() => setCurrentPage(AppPage.UPLOAD)}>
                Open Studio
              </Button>
            </div>
          )}

          {/* Credit Packs Grid */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {CREDIT_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`bg-white/95 backdrop-blur-md border rounded-xl p-6 flex flex-col justify-between shadow-lg ${
                  plan.recommended ? 'border-[#141413] ring-2 ring-white/80' : 'border-white/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <h2 className="text-base font-semibold text-[#141413]">{plan.name}</h2>
                    {plan.recommended && (
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-primary-muted text-primary font-semibold">
                        Popular
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-stone-500 mb-4">
                    {formatPerTrackPrice(plan, currency)}
                  </p>

                  <div className="flex items-baseline gap-1.5 mb-5 pb-4 border-b border-hairline">
                    <span className="text-3xl font-heading font-bold text-[#141413] tabular-nums">
                      {formatPlanPrice(plan, currency)}
                    </span>
                    <span className="text-xs font-mono text-stone-500">
                      / {plan.credits} songs
                    </span>
                  </div>

                  <ul className="space-y-2.5 mb-6">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-stone-700">
                        <IconCheckCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  variant={plan.recommended ? 'primary' : 'secondary'}
                  className="w-full"
                  onClick={() => setActivePlan(plan)}
                >
                  Buy {plan.credits} Credits
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Direct WhatsApp Billing Support */}
      <div className="mb-6 p-4 rounded-xl bg-emerald-50/75 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#141413]">
            Need help with Bank Transfer, USSD, or bulk studio credits?
          </p>
          <p className="text-xs text-stone-600 mt-0.5">
            Message our support desk directly on WhatsApp and we will resolve it fast.
          </p>
        </div>
        <a
          href={buildWhatsAppSupportUrl('buying Afromaster credits')}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#141413] hover:bg-stone-800 text-white text-xs font-semibold transition-colors shrink-0"
        >
          Chat on WhatsApp
        </a>
      </div>

      {/* Recent Receipts */}
      {transactions.length > 0 && (
        <div className="studio-panel rounded-xl p-5">
          <h2 className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-3">
            Receipts ({transactions.length})
          </h2>
          <div className="divide-y divide-hairline">
            {transactions.map((t) => (
              <div key={t.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-medium text-[#141413]">{t.planName}</span>
                  <span className="font-mono text-stone-500 ml-2">{t.reference}</span>
                </div>
                <div className="font-mono text-stone-700">
                  +{t.creditsAdded} cr · {t.amountFormatted}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PaystackCheckoutModal
        isOpen={Boolean(activePlan)}
        onClose={() => setActivePlan(null)}
        plan={activePlan}
        currency={currency}
        onCurrencyChange={setCurrency}
        defaultEmail={user?.email || ''}
        customerName={user?.name || ''}
        userUid={user?.uid}
        onPaymentComplete={handlePaymentComplete}
      />
    </div>
  );
};

export default BuyCreditsPage;