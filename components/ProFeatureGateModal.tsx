import React, { useState } from 'react';
import Modal from './Modal';
import Button from './Button';
import PaystackCheckoutModal from './PaystackCheckoutModal';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, PaymentTransaction, ProFeatureId } from '../types';
import { PRO_FEATURES } from '../services/entitlements';
import {
  CREDIT_PLANS,
  CreditPlan,
  SupportedCurrency,
  formatPlanPrice,
} from '../services/paymentService';
import { IconCheckCircle, IconLockClosed } from '../constants';

interface ProFeatureGateModalProps {
  featureId: ProFeatureId | null;
  onClose: () => void;
  onUnlocked?: (featureId: ProFeatureId) => void;
}

const ProFeatureGateModal: React.FC<ProFeatureGateModalProps> = ({
  featureId,
  onClose,
  onUnlocked,
}) => {
  const {
    credits,
    user,
    unlockFeatureWithCredits,
    recordPurchase,
    setCurrentPage,
  } = useAppContext();

  const [currency, setCurrency] = useState<SupportedCurrency>('NGN');
  const [checkoutPlan, setCheckoutPlan] = useState<CreditPlan | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!featureId) return null;
  const feature = PRO_FEATURES[featureId];
  if (!feature) return null;

  const canAffordWithCredits = credits >= feature.creditCost;
  const starterPack = CREDIT_PLANS[0];
  const proPack = CREDIT_PLANS.find((p) => p.id === 'pro-studio') || CREDIT_PLANS[2];

  const handleUnlockWithCredits = async () => {
    const ok = await unlockFeatureWithCredits(featureId);
    if (ok) {
      setStatusMessage(null);
      onUnlocked?.(featureId);
      onClose();
    } else {
      setStatusMessage(`You need ${feature.creditCost} credits (${credits} available).`);
    }
  };

  const handlePaymentComplete = (txn: PaymentTransaction, plan: CreditPlan) => {
    recordPurchase(txn, plan.tierGrant, plan.billingCycle);
    setCheckoutPlan(null);
    onUnlocked?.(featureId);
    onClose();
  };

  return (
    <>
      <Modal
        isOpen={Boolean(featureId) && !checkoutPlan}
        onClose={onClose}
        title="Unlock Studio Tool"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-surface border border-hairline flex items-center justify-center text-[#141413] shrink-0">
              <IconLockClosed className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-semibold text-[#141413]">
                {feature.title}
              </h3>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">{feature.summary}</p>
            </div>
          </div>

          <ul className="space-y-2 studio-inset rounded-xl p-3.5">
            {feature.highlights.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs text-stone-700">
                <IconCheckCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          {/* Unlock with Existing Credits */}
          <div className="p-3.5 rounded-xl bg-surface border border-hairline">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#141413]">Use Credits</p>
                <p className="text-[11px] text-stone-600">
                  Cost: <span className="font-mono">{feature.creditCost} {feature.creditCost === 1 ? 'credit' : 'credits'}</span> · Balance:{' '}
                  <span className="font-mono font-semibold text-[#141413]">{credits} cr</span>
                </p>
              </div>
              <Button
                size="sm"
                variant={canAffordWithCredits ? 'primary' : 'secondary'}
                disabled={!canAffordWithCredits}
                onClick={handleUnlockWithCredits}
              >
                {canAffordWithCredits
                  ? `Unlock (${feature.creditCost} cr)`
                  : `Need ${feature.creditCost - credits} more`}
              </Button>
            </div>
            {statusMessage && <p className="text-[11px] text-amber-700 mt-1">{statusMessage}</p>}
          </div>

          {/* Buy a Credit Pack */}
          <div className="p-3.5 rounded-xl bg-white border border-hairline space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#141413]">Or Buy a Credit Pack</p>
              <div className="inline-flex rounded-md bg-surface border border-hairline p-0.5 shrink-0">
                {(['NGN', 'USD'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCurrency(c)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                      currency === c ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCheckoutPlan(starterPack)}
                className="p-3 rounded-lg bg-canvas border border-hairline hover:border-[#141413] text-left transition-colors cursor-pointer"
              >
                <span className="text-xs font-semibold text-[#141413] block">{starterPack.name}</span>
                <p className="text-sm font-mono font-bold text-[#141413] tabular-nums mt-0.5">
                  {formatPlanPrice(starterPack, currency)}
                </p>
                <p className="text-[11px] text-stone-500 mt-0.5">{starterPack.credits} credits</p>
              </button>

              <button
                type="button"
                onClick={() => setCheckoutPlan(proPack)}
                className="p-3 rounded-lg bg-canvas border border-[#141413] hover:bg-surface text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#141413]">{proPack.name}</span>
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-primary-muted text-primary font-semibold">
                    All Tools
                  </span>
                </div>
                <p className="text-sm font-mono font-bold text-[#141413] tabular-nums mt-0.5">
                  {formatPlanPrice(proPack, currency)}
                </p>
                <p className="text-[11px] text-stone-500 mt-0.5">{proPack.credits} credits + Pro unlocked</p>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-hairline text-xs">
            <button
              type="button"
              onClick={() => {
                onClose();
                setCurrentPage(AppPage.BUY_CREDITS);
              }}
              className="text-stone-600 hover:text-[#141413] font-medium cursor-pointer"
            >
              See all credit packs
            </button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              Not Now
            </Button>
          </div>
        </div>
      </Modal>

      <PaystackCheckoutModal
        isOpen={Boolean(checkoutPlan)}
        onClose={() => setCheckoutPlan(null)}
        plan={checkoutPlan}
        currency={currency}
        onCurrencyChange={setCurrency}
        defaultEmail={user?.email || ''}
        customerName={user?.name || ''}
        onPaymentComplete={handlePaymentComplete}
      />
    </>
  );
};

export default ProFeatureGateModal;
