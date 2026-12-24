import type { Metadata } from "next";

import { HowContent } from "@/components/pages/HowContent";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Some weeds live through the spray. Arpent is a drone and a map designed to find them while they are still patches. It carries a camera and no chemicals. With sources, and what is not proven yet.",
};

export default function HowPage() {
  return <HowContent />;
}
