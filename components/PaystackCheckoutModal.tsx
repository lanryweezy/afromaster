import React, { useState, useEffect } from 'react';
import Modal from './Modal';
import Button from './Button';
import {
  CreditPlan,
  SupportedCurrency,
  formatPlanPrice,
  initiatePaystackPayment,
  isValidEmail,
} from '../services/paymentService';
import { PaymentTransaction } from '../types';
import { IconLockClosed, IconAlertTriangle } from '../constants';
import { buildWhatsAppSupportUrl } from '../utils/supportLinks';

interface PaystackCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  plan: CreditPlan | null;
  currency: SupportedCurrency;
  onCurrencyChange: (currency: SupportedCurrency) => void;
  defaultEmail?: string;
  customerName?: string;
  userUid?: string;
  onPaymentComplete: (txn: PaymentTransaction, plan: CreditPlan) => void;
}

const PaystackCheckoutModal: React.FC<PaystackCheckoutModalProps> = ({
  isOpen,
  onClose,
  plan,
  currency,
  onCurrencyChange,
  defaultEmail = '',
  customerName = '',
  userUid,
  onPaymentComplete,
}) => {
  const [email, setEmail] = useState(defaultEmail);
  const [isLaunching, setIsLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setEmail(defaultEmail || '');
      setError(null);
      setIsLaunching(false);
    }
  }, [isOpen, defaultEmail, plan?.id]);

  if (!plan) return null;

  const formattedPrice = formatPlanPrice(plan, currency);
  const perMaster =
    currency === 'USD'
      ? `$${(plan.priceUsd / plan.credits).toFixed(2)}`
      : `₦${Math.round(plan.priceNgn / plan.credits).toLocaleString('en-NG')}`;

  const handlePay = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidEmail(email)) {
      setError('Enter a valid email address for your Paystack payment receipt.');
      return;
    }

    setIsLaunching(true);
    initiatePaystackPayment({
      email: email.trim(),
      customerName,
      uid: userUid,
      plan,
      currency,
      onLoad: () => {
        setIsLaunching(false);
      },
      onSuccess: (result) => {
        setIsLaunching(false);
        const txn: PaymentTransaction = {
          id: `txn_${Date.now()}`,
          reference: result.reference,
          planId: plan.id,
          planName: plan.name,
          creditsAdded: plan.credits,
          amountFormatted: formattedPrice,
          currency,
          email: email.trim(),
          date: new Date().toISOString(),
          verifiedByServer: result.verifiedByServer,
          billingCycle: plan.billingCycle,
          tierGranted: plan.tierGrant,
          entitlements: result.entitlements,
        };
        onPaymentComplete(txn, plan);
      },
      onCancel: () => {
        setIsLaunching(false);
        setError('Checkout closed before completion. No charge was made.');
      },
      onError: (msg) => {
        setIsLaunching(false);
        setError(msg);
      },
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Checkout: ${plan.name}`}>
      <form onSubmit={handlePay} className="space-y-4">
        {/* Order Summary */}
        <div className="studio-inset rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-[#141413]">{plan.name}</p>
                {plan.unlocksProSuite && (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-primary-muted text-primary">
                    PRO TOOLS
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-600 mt-0.5">
                {plan.credits} {plan.credits === 1 ? 'Song Credit' : 'Song Credits'} ({perMaster}/song) · Never expire
              </p>
            </div>
            <span className="text-xl font-heading font-bold text-[#141413] tabular-nums">
              {formattedPrice}
            </span>
          </div>

          <div className="pt-2.5 mt-2.5 border-t border-hairline flex items-center justify-between text-[11px] font-mono">
            <span className="text-stone-500">Currency</span>
            <div className="inline-flex rounded-md bg-white border border-hairline p-0.5">
              {(['NGN', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onCurrencyChange(c)}
                  className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                    currency === c ? 'bg-[#141413] text-white' : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Receipt Email Input */}
        <div>
          <label
            htmlFor="paystack-receipt-email"
            className="block text-xs font-medium text-stone-700 mb-1.5"
          >
            Email for receipt
          </label>
          <input
            id="paystack-receipt-email"
            type="email"
            required
            placeholder="you@studio.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full studio-control rounded-lg px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-stone-400 focus:outline-none"
          />
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
            <IconAlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <Button
          type="submit"
          size="lg"
          variant="primary"
          className="w-full"
          isLoading={isLaunching}
          leftIcon={<IconLockClosed className="w-4 h-4" />}
        >
          Pay {formattedPrice}
        </Button>

        <div className="text-center pt-1">
          <a
            href={buildWhatsAppSupportUrl(`buying ${plan.name} (${formattedPrice})`)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-stone-500 hover:text-emerald-800 transition-colors"
          >
            Need help with transfer or card?{' '}
            <span className="font-semibold text-emerald-700 underline">Chat on WhatsApp</span>
          </a>
        </div>
      </form>
    </Modal>
  );
};

export default PaystackCheckoutModal;
