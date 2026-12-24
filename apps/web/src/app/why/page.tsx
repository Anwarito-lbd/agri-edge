import type { Metadata } from "next";

import { WhyContent } from "@/components/why/WhyContent";

export const metadata: Metadata = {
  title: "Why fly after the spray",
  description:
    "Some weeds live through the spray. This drone is designed to find them while they are still patches. It carries a camera and no chemicals. With sources, and what is not proven yet.",
};

export default function WhyPage() {
  return <WhyContent />;
}
