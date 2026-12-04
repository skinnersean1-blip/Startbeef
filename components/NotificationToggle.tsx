"use client";

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";

export function NotificationToggle() {
  const { data: session } = useSession();
  const [isSupported, setIsSupported] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Check if push notifications are supported
    const supported = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
    setIsSupported(supported);

    if (supported) {
      checkSubscription();
    }
  }, [session]);

  async function checkSubscription() {
    try {
      const registration = await navigator.serviceWorker.getRegistration("/sw.js");
      const subscription = await registration?.pushManager.getSubscription();
      setIsSubscribed(!!subscription);
      // Re-register with the server in case it dropped this device or another account used it last.
      if (subscription && session?.user) {
        fetch("/api/notifications/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(subscription.toJSON()),
        }).catch(() => {});
      }
    } catch (error) {
      console.error("Error checking subscription:", error);
    }
  }

  async function subscribe() {
    if (!session?.user) {
      alert("Please sign in to enable notifications");
      return;
    }

    setIsLoading(true);

    // Each step reports its own failure so a problem can actually be diagnosed.
    let step = "registering the service worker";
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      step = "asking for notification permission";
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        alert(
          permission === "denied"
            ? "Notifications are blocked for this site. Allow them in your browser's site settings (the icon left of the address bar), then try again."
            : "Notification permission wasn't granted."
        );
        return;
      }

      step = "loading the push key from the server";
      const vapidResponse = await fetch("/api/notifications/vapid");
      const vapid = await vapidResponse.json().catch(() => ({}));
      if (!vapidResponse.ok || !vapid.publicKey) {
        throw new Error(vapid.error || `server returned ${vapidResponse.status}`);
      }
      const applicationServerKey = urlBase64ToUint8Array(vapid.publicKey);

      step = "subscribing with the browser's push service";
      let subscription: PushSubscription;
      try {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      } catch (err) {
        // A leftover subscription made with an older key blocks re-subscribing; clear it and retry once.
        const existing = await registration.pushManager.getSubscription();
        if (!existing) throw err;
        await existing.unsubscribe();
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      }

      step = "saving the subscription to your account";
      const response = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `server returned ${response.status}`);
      }

      setIsSubscribed(true);
    } catch (error) {
      console.error(`Error subscribing (${step}):`, error);
      const detail = error instanceof Error ? error.message : String(error);
      alert(`Couldn't enable notifications while ${step}: ${detail}`);
    } finally {
      setIsLoading(false);
    }
  }

  async function unsubscribe() {
    setIsLoading(true);

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        await fetch("/api/notifications/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });

        await subscription.unsubscribe();
        setIsSubscribed(false);
      }
    } catch (error) {
      console.error("Error unsubscribing:", error);
      alert("Failed to disable notifications");
    } finally {
      setIsLoading(false);
    }
  }

  if (!isSupported || !session?.user) return null;

  return (
    <button
      onClick={isSubscribed ? unsubscribe : subscribe}
      disabled={isLoading}
      className={`text-xs font-bold tracking-widest px-3 py-1.5 rounded-full border transition-all ${
        isSubscribed
          ? "border-beef-gold bg-beef-gold/10 text-beef-gold"
          : "border-beef-border text-beef-text-muted hover:border-beef-gold/50"
      } disabled:opacity-40`}
    >
      {isLoading ? "..." : isSubscribed ? "🔔 NOTIFICATIONS ON" : "🔕 ENABLE NOTIFICATIONS"}
    </button>
  );
}

// Helper functions
function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
