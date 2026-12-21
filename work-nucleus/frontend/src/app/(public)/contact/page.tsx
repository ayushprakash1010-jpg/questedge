import type { Metadata } from "next";
import { ContactClient } from "./contact-client";

export const metadata: Metadata = {
  title: "Contact Us",
  description:
    "Reach the QuestEdge team for company mandate setup, talent scout verification, candidate support, or general inquiries.",
};

export default function ContactPage() {
  return <ContactClient />;
}
