import type { Metadata } from "next";
import EcgLab from "@/components/EcgLab";

export const metadata: Metadata = {
  title: "Filtro passa-faixa em ECG",
  description: "Passa-baixas e passa-altas RC em série, com buffer, aplicados a um ECG ruidoso.",
};

export default function Page() {
  return <EcgLab />;
}
