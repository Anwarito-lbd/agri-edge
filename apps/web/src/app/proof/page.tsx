import type { Metadata } from "next";

import { ProofContent } from "@/components/pages/ProofContent";

export const metadata: Metadata = {
  title: "Evidence",
  description:
    "What agri-edge has shown so far and what it has not: a simulated test flight, detector outputs on public photos, and the engineering charts.",
};

export default function ProofPage() {
  return <ProofContent />;
}
