import type { Metadata } from "next";

import { HardwareContent } from "@/components/pages/HardwareContent";

export const metadata: Metadata = {
  title: "The aircraft in 3D",
  description:
    "Turn the agri-edge scouting drone around, pull it apart and see what its camera sees. A design with calculated figures; not built or flown yet.",
};

export default function HardwarePage() {
  return <HardwareContent />;
}
