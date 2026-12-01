"use client";

import { AppNav } from "@/components/app-nav";
import { PaywallPanel } from "@/components/paywall-sheet";

export default function ProPage() {
  return <main className="shell appPage proPage">
    <PaywallPanel />
    <AppNav active="settings" />
  </main>;
}
