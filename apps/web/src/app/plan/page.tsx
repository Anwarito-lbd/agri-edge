import type { Metadata } from "next";

import { PlanContent } from "@/components/plan/PlanContent";

export const metadata: Metadata = {
  title: "Plan a field",
  description:
    "Outline your field anywhere in Canada and see how the agri-edge drone would photograph it: passes, flying time, batteries and the smallest weed it could find. Calculated from the design.",
};

export default function PlanPage() {
  return <PlanContent />;
}
