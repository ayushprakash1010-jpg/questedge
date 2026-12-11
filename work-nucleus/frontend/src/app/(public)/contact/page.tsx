"use client";

import { useState } from "react";
import { Mail, CheckCircle2, Building2, Target, UserCircle, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export default function ContactPage() {
  const [submitted, setSubmitted] = useState(false);
  const [reason, setReason] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  function getRecipientEmail(selectedReason: string) {
    if (selectedReason === "recruiter-join") return "recruiters@questedge.com";
    if (selectedReason === "candidate-help") return "candidates@questedge.com";
    return "companies@questedge.com";
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const to = getRecipientEmail(reason);
    const subject = `[QuestEdge Contact] ${reason || "Inquiry"} - ${firstName} ${lastName}`.trim();
    const body = `Name: ${firstName} ${lastName}\nEmail: ${email}\nTopic: ${reason}\n\n${message}`;
    if (typeof window !== "undefined") {
      window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    }
    setSubmitted(true);
  }

  return (
    <section className="bg-slate-50 dark:bg-slate-950 py-24 sm:py-32 min-h-screen">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        
        {/* Header */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
            <MessageSquare className="h-4 w-4" /> Contact Us
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 sm:text-5xl">
            We're here to help
          </h1>
          <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
            We're here for every side of the marketplace — Companies, Talent Scouts, and Candidates.
          </p>
        </div>

        {/* Quick Contact Cards */}
        <div className="mx-auto mt-16 grid max-w-5xl gap-6 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-forest-50 dark:bg-emerald-950/40">
              <Building2 className="h-6 w-6 text-forest-900 dark:text-emerald-300" />
            </div>
            <h3 className="mt-4 font-semibold text-slate-900 dark:text-slate-100">Companies</h3>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Need help posting mandates, setting up billing, or managing referrals?
            </p>
            <a href="mailto:companies@questedge.com" className="mt-4 inline-flex items-center text-sm font-semibold text-forest-900 dark:text-emerald-300 hover:text-emerald-700 dark:hover:text-emerald-300">
              companies@questedge.com &rarr;
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/40">
              <Target className="h-6 w-6 text-teal-700 dark:text-teal-300" />
            </div>
            <h3 className="mt-4 font-semibold text-slate-900 dark:text-slate-100">Talent Scouts</h3>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Questions about KYC verification, payouts, or how escrow rewards work?
            </p>
            <a href="mailto:recruiters@questedge.com" className="mt-4 inline-flex items-center text-sm font-semibold text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-teal-200">
              recruiters@questedge.com &rarr;
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <UserCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <h3 className="mt-4 font-semibold text-slate-900 dark:text-slate-100">Candidates</h3>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Need help with consent requests, profile management, or job tracking?
            </p>
            <a href="mailto:candidates@questedge.com" className="mt-4 inline-flex items-center text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300">
              candidates@questedge.com &rarr;
            </a>
          </div>
        </div>

        {/* Contact Form */}
        <div className="mx-auto mt-16 max-w-2xl">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 shadow-xl">
            {submitted ? (
              <div className="flex h-full flex-col items-center justify-center text-center py-12">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                </div>
                <h3 className="mt-6 text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Message sent!
                </h3>
                <p className="mt-2 text-base text-slate-600 dark:text-slate-400">
                  We'll route this to the right team and get back to you within 24 hours.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                <div>
                  <Label htmlFor="contact-reason">What&apos;s this about?</Label>
                  <select
                    id="contact-reason"
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="mt-1.5 block w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  >
                    <option value="">Select a reason...</option>
                    <option value="company-setup">I want to post mandates as a company</option>
                    <option value="recruiter-join">I want to join as a talent scout</option>
                    <option value="candidate-help">I need help with my candidate application</option>
                    <option value="billing">I have a billing or payment question</option>
                    <option value="support">Technical support</option>
                    <option value="press">Partnership / press inquiry</option>
                  </select>
                </div>

                <div className="grid gap-6 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="contact-first">First Name</Label>
                    <Input id="contact-first" type="text" className="mt-1.5" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="contact-last">Last Name</Label>
                    <Input id="contact-last" type="text" className="mt-1.5" required value={lastName} onChange={(e) => setLastName(e.target.value)} />
                  </div>
                </div>

                <div>
                  <Label htmlFor="contact-email">Email Address</Label>
                  <Input id="contact-email" type="email" className="mt-1.5" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>

                <div>
                  <Label htmlFor="contact-message">Message</Label>
                  <Textarea id="contact-message" rows={5} className="mt-1.5" required placeholder="How can we help you?" value={message} onChange={(e) => setMessage(e.target.value)} />
                </div>

                <Button type="submit" size="lg" className="w-full h-12 text-base bg-emerald-700 hover:bg-emerald-800">
                  Send Message
                </Button>
              </form>
            )}
          </div>
        </div>

      </div>
    </section>
  );
}
