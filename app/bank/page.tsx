"use client";

import { useState, useEffect, useCallback, Suspense, type FormEvent } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BackButton } from "@/components/BackButton";

type Transaction = {
  id: string;
  type: string;
  amount: number;
  status: string;
  relatedBeefId: string | null;
  createdAt: string;
};

const TYPE_LABEL: Record<string, string> = {
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  ANTE: "Ante Locked",
  PAYOUT: "Winnings",
  REFUND: "Refund",
};

const TYPE_COLOR: Record<string, string> = {
  DEPOSIT: "text-beef-gold",
  WITHDRAWAL: "text-beef-orange",
  ANTE: "text-beef-text-muted",
  PAYOUT: "text-beef-gold",
  REFUND: "text-beef-gold",
};

const TYPE_SIGN: Record<string, string> = {
  DEPOSIT: "+",
  WITHDRAWAL: "−",
  ANTE: "−",
  PAYOUT: "+",
  REFUND: "+",
};

function BankContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [balance, setBalance] = useState<number | null>(null);
  const [totalEarnings, setTotalEarnings] = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  const [depositAmount, setDepositAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [depositLoading, setDepositLoading] = useState(false);
  const [withdrawLoading, setWithdrawLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showFeeConfirm, setShowFeeConfirm] = useState(false);
  const [dontShowFeeAgain, setDontShowFeeAgain] = useState(false);

  // Bank account state (deprecated - using Stripe Connect now)
  const [hasBankAccount, setHasBankAccount] = useState(false);
  const [bankAccountLast4, setBankAccountLast4] = useState("");
  const [showBankForm, setShowBankForm] = useState(false);
  const [routingNumber, setRoutingNumber] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [bankAccountLoading, setBankAccountLoading] = useState(false);

  // Stripe Connect state
  const [stripeConnected, setStripeConnected] = useState(false);
  const [stripeConnecting, setStripeConnecting] = useState(false);

  const depositStatus = searchParams.get("deposit");

  const fetchBalance = useCallback(async () => {
    const res = await fetch("/api/bank/balance");
    if (res.ok) {
      const data = await res.json();
      setBalance(data.balance);
      setTotalEarnings(data.totalEarnings);
      setTransactions(data.transactions);
    }
    setLoading(false);
  }, []);

  const fetchBankAccount = useCallback(async () => {
    const res = await fetch("/api/bank/account");
    if (res.ok) {
      const data = await res.json();
      setHasBankAccount(data.hasBankAccount);
      setBankAccountLast4(data.last4 || "");
    }
  }, []);

  const fetchStripeConnect = useCallback(async () => {
    const res = await fetch("/api/stripe/connect/status");
    if (res.ok) {
      const data = await res.json();
      setStripeConnected(data.connected);
      if (data.connected) {
        // Stripe can finish activating just after the return redirect; drop the stale "still verifying" notice.
        setMessage((prev) =>
          prev?.type === "error" && prev.text.startsWith("Stripe connection failed")
            ? { type: "success", text: "Stripe account connected. You can now withdraw funds." }
            : prev
        );
      } else if (data.reconnectRequired) {
        setMessage({ type: "error", text: "Your previous payout account couldn't be found on Stripe. Please connect your Stripe account again to withdraw." });
      } else if (data.onboardingIncomplete) {
        setMessage({ type: "error", text: "Your Stripe payout account isn't finished yet. Click Connect to complete Stripe's setup steps." });
      }
    }
  }, []);

  const handleSaveBankAccount = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBankAccountLoading(true);

    try {
      const res = await fetch("/api/bank/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routingNumber,
          accountNumber,
          accountHolderName,
        }),
      });

      const data = await res.json();
      setBankAccountLoading(false);

      if (!res.ok) {
        const errorMsg = data.details ? `${data.error}: ${data.details}` : (data.error || "Failed to save bank account");
        setMessage({ type: "error", text: errorMsg });
        console.error("Bank account save error:", data);
        return;
      }

      setMessage({ type: "success", text: "Bank account saved successfully!" });
      setHasBankAccount(true);
      setBankAccountLast4(data.last4);
      setShowBankForm(false);
      setRoutingNumber("");
      setAccountNumber("");
      setAccountHolderName("");
    } catch {
      setBankAccountLoading(false);
      setMessage({ type: "error", text: "Failed to save bank account" });
    }
  };

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/signin");
      return;
    }
    if (status === "authenticated") {
      fetchBalance();
      fetchBankAccount();
      fetchStripeConnect();
    }
  }, [status, router, fetchBalance, fetchBankAccount, fetchStripeConnect]);

  useEffect(() => {
    if (depositStatus === "success") {
      setMessage({ type: "success", text: "Deposit successful! Your balance will update shortly." });
    } else if (depositStatus === "cancelled") {
      setMessage({ type: "error", text: "Deposit cancelled." });
    }

    // Handle Stripe Connect callback
    const connectSuccess = searchParams.get("connect_success");
    const connectError = searchParams.get("connect_error");

    if (connectSuccess) {
      setMessage({ type: "success", text: "Stripe account connected successfully! You can now withdraw funds." });
      setStripeConnected(true);
    } else if (connectError) {
      setMessage({ type: "error", text: `Stripe connection failed: ${connectError}` });
    }

    // Show these one-time results once, then drop them from the address so a reload doesn't replay them.
    if (depositStatus || connectSuccess || connectError) {
      window.history.replaceState(null, "", "/bank");
    }
  }, [depositStatus, searchParams, router]);

  // Calculate Stripe fees (2.9% + $0.30)
  const calculateFees = (amount: number) => {
    const STRIPE_PERCENTAGE = 0.029;
    const STRIPE_FIXED = 0.30;
    const totalCharge = (amount + STRIPE_FIXED) / (1 - STRIPE_PERCENTAGE);
    const fee = totalCharge - amount;
    return {
      amount,
      fee: Math.round(fee * 100) / 100,
      total: Math.round(totalCharge * 100) / 100
    };
  };

  const handleDeposit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);

    // Check if user has opted out of fee confirmation
    const skipFeeConfirm = localStorage.getItem('skipDepositFeeConfirm') === 'true';

    if (!skipFeeConfirm) {
      // Show fee confirmation dialog
      setShowFeeConfirm(true);
      return;
    }

    // Proceed with deposit
    await proceedWithDeposit();
  };

  const proceedWithDeposit = async () => {
    setShowFeeConfirm(false);
    setDepositLoading(true);

    // Save preference if checkbox was checked
    if (dontShowFeeAgain) {
      localStorage.setItem('skipDepositFeeConfirm', 'true');
    }

    try {
      const res = await fetch("/api/bank/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: parseFloat(depositAmount) }),
      });

      const data = await res.json();
      setDepositLoading(false);

      if (!res.ok) {
        setMessage({ type: "error", text: data.error || "Something went wrong" });
        return;
      }

      if (!data.url) {
        setMessage({ type: "error", text: "No checkout URL returned — check Stripe config" });
        return;
      }

      window.location.href = data.url;
    } catch {
      setDepositLoading(false);
      setMessage({ type: "error", text: "Could not reach the server. Try again." });
    }
  };

  const handleWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setWithdrawLoading(true);

    const res = await fetch("/api/bank/withdraw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: parseFloat(withdrawAmount) }),
    });

    const data = await res.json();
    setWithdrawLoading(false);

    if (!res.ok) {
      const errorMsg = data.details ? `${data.error}: ${data.details}` : data.error;
      setMessage({ type: "error", text: errorMsg });
      console.error("Withdrawal error:", data);
      if (res.status === 409) fetchStripeConnect(); // payout account was disconnected; show the Connect button
      return;
    }

    setMessage({ type: "success", text: data.message });
    setWithdrawAmount("");
    fetchBalance();
  };

  if (status === "loading" || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-beef-text-muted">Loading...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="container-beef py-6">
        <div className="flex items-center justify-between">
          <Link href="/">
            <div className="cursor-pointer">
              <p className="section-label mb-1">OPINION MARKET</p>
              <h1 className="text-4xl font-bold tracking-tighter">BEEF</h1>
            </div>
          </Link>
          <Link
            href={`/@${session?.user?.handle || session?.user?.username}`}
            className="text-sm text-beef-text-muted hover:text-beef-gold transition-colors"
          >
            @{session?.user?.handle || session?.user?.username}
          </Link>
        </div>
      </header>

      <div className="container-beef pb-20">
        <div className="mb-6"><BackButton /></div>
        <div className="max-w-2xl mx-auto">

          <div className="mb-8">
            <p className="section-label mb-2">BEEF BANK</p>
            <h2 className="text-4xl sm:text-5xl font-bold tracking-tighter">
              {balance !== null ? (
                <span className="text-beef-gold">${balance.toFixed(2)}</span>
              ) : "—"}
            </h2>
            <p className="text-beef-text-muted text-sm mt-1">
              All-time earnings: ${totalEarnings.toFixed(2)}
            </p>
          </div>

          {message && (
            <div className={`mb-6 px-4 py-3 rounded-lg border text-sm ${
              message.type === "success"
                ? "bg-beef-gold/10 border-beef-gold text-beef-gold"
                : "bg-red-900/20 border-red-500 text-red-400"
            }`}>
              {message.text}
            </div>
          )}

          {/* Fee Confirmation Dialog */}
          {showFeeConfirm && depositAmount && (
            <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
              <div className="card-beef max-w-md w-full">
                <h3 className="text-xl font-bold mb-4">Confirm Deposit</h3>
                <div className="space-y-3 mb-6">
                  <div className="flex justify-between text-sm">
                    <span className="text-beef-text-muted">Deposit Amount:</span>
                    <span className="font-bold">${calculateFees(parseFloat(depositAmount)).amount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-beef-text-muted">Processing Fee:</span>
                    <span className="text-beef-orange">+${calculateFees(parseFloat(depositAmount)).fee.toFixed(2)}</span>
                  </div>
                  <div className="border-t border-beef-border pt-3 flex justify-between">
                    <span className="font-bold">Total Charge:</span>
                    <span className="font-bold text-beef-gold text-lg">${calculateFees(parseFloat(depositAmount)).total.toFixed(2)}</span>
                  </div>
                  <p className="text-xs text-beef-text-muted">
                    This fee covers Stripe payment processing (2.9% + $0.30). You&apos;ll receive exactly ${parseFloat(depositAmount).toFixed(2)} in your BEEF account.
                  </p>
                </div>

                <div className="mb-6">
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dontShowFeeAgain}
                      onChange={(e) => setDontShowFeeAgain(e.target.checked)}
                      className="mt-1"
                    />
                    <span className="text-beef-text-muted">Don&apos;t show this message again</span>
                  </label>
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowFeeConfirm(false);
                      setDontShowFeeAgain(false);
                    }}
                    className="flex-1 btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={proceedWithDeposit}
                    className="flex-1 btn-primary"
                  >
                    Confirm & Pay
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-10">
            {/* Deposit */}
            <div className="card-beef">
              <p className="section-label mb-4">DEPOSIT FUNDS</p>
              <form onSubmit={handleDeposit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Amount (USD)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-3 text-beef-gold font-bold">$</span>
                    <input
                      type="number"
                      min="5"
                      max="10000"
                      step="1"
                      required
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      className="w-full pl-8 pr-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors"
                      placeholder="50"
                    />
                  </div>
                  <p className="text-xs text-beef-text-muted mt-1">Min $5 · Max $10,000</p>
                </div>
                <button
                  type="submit"
                  disabled={depositLoading}
                  className="w-full btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {depositLoading ? "Redirecting..." : "Deposit via Stripe"}
                </button>
              </form>
            </div>

            {/* Withdraw */}
            <div className="card-beef">
              <p className="section-label mb-4">WITHDRAW FUNDS</p>

              {!stripeConnected && (
                <div className="space-y-4">
                  <p className="text-sm text-beef-text-muted">
                    Connect your Stripe account to enable instant withdrawals to your bank.
                  </p>
                  <a
                    href="/api/stripe/connect/authorize"
                    className="block w-full btn-primary text-center"
                  >
                    Connect Stripe Account
                  </a>
                  <p className="text-xs text-beef-text-muted">
                    You'll be redirected to Stripe to securely connect your account.
                  </p>
                </div>
              )}

              {showBankForm && (
                <form onSubmit={handleSaveBankAccount} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Account Holder Name</label>
                    <input
                      type="text"
                      required
                      value={accountHolderName}
                      onChange={(e) => setAccountHolderName(e.target.value)}
                      className="w-full px-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors"
                      placeholder="John Doe"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Routing Number</label>
                    <input
                      type="text"
                      required
                      pattern="\d{9}"
                      maxLength={9}
                      value={routingNumber}
                      onChange={(e) => setRoutingNumber(e.target.value.replace(/\D/g, ""))}
                      className="w-full px-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors"
                      placeholder="110000000"
                    />
                    <p className="text-xs text-beef-text-muted mt-1">9 digits</p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Account Number</label>
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={17}
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                      className="w-full px-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors"
                      placeholder="000123456789"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setShowBankForm(false)}
                      className="flex-1 btn-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={bankAccountLoading}
                      className="flex-1 btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {bankAccountLoading ? "Saving..." : "Save"}
                    </button>
                  </div>
                </form>
              )}

              {stripeConnected && (
                <form onSubmit={handleWithdraw} className="space-y-4">
                  <div className="mb-4 p-3 bg-beef-bg-light rounded-lg">
                    <p className="text-xs text-beef-text-muted mb-1">Stripe Account</p>
                    <p className="text-sm font-medium text-green-500">✓ Connected</p>
                    <p className="text-xs text-beef-text-muted mt-1">
                      Withdrawals go to your Stripe account, then to your bank.
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Amount (USD)</label>
                    <div className="relative">
                      <span className="absolute left-4 top-3 text-beef-gold font-bold">$</span>
                      <input
                        type="number"
                        min="5"
                        max={balance ?? undefined}
                        step="1"
                        required
                        value={withdrawAmount}
                        onChange={(e) => setWithdrawAmount(e.target.value)}
                        className="w-full pl-8 pr-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors"
                        placeholder="50"
                      />
                    </div>
                    <p className="text-xs text-beef-text-muted mt-1">
                      Available: ${(balance ?? 0).toFixed(2)} · 2–3 business days
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={withdrawLoading || (balance ?? 0) <= 0}
                    className="w-full btn-secondary disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {withdrawLoading ? "Processing..." : "Withdraw to Bank"}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Transaction history */}
          <div>
            <p className="section-label mb-4">TRANSACTION HISTORY</p>
            {transactions.length === 0 ? (
              <div className="card-beef text-center py-10">
                <p className="text-beef-text-muted text-sm">No transactions yet. Deposit funds to start beefing.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {transactions.map((tx) => (
                  <div key={tx.id} className="card-beef flex items-center justify-between">
                    <div>
                      <p className="font-bold text-sm">{TYPE_LABEL[tx.type] ?? tx.type}</p>
                      <p className="text-xs text-beef-text-muted">
                        {new Date(tx.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {tx.status === "PENDING" && (
                          <span className="ml-2 text-beef-orange">· Pending</span>
                        )}
                      </p>
                      {tx.relatedBeefId && (
                        <Link
                          href={`/beef/${tx.relatedBeefId}`}
                          className="text-xs text-beef-gold hover:text-beef-gold-light transition-colors"
                        >
                          View Beef →
                        </Link>
                      )}
                    </div>
                    <p className={`text-lg font-bold ${TYPE_COLOR[tx.type] ?? "text-beef-text"}`}>
                      {TYPE_SIGN[tx.type] ?? ""}${tx.amount.toFixed(2)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="text-center mt-10">
            <Link href="/" className="text-beef-text-muted text-sm hover:text-beef-gold transition-colors">
              ← BACK
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BankPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><p className="text-beef-text-muted">Loading...</p></div>}>
      <BankContent />
    </Suspense>
  );
}
