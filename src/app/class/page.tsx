import type { Metadata } from "next";
import { ClassRotationStudio } from "@/components/class/ClassRotationStudio";

export const metadata: Metadata = {
  title: "Class rotation · Iskrel",
  description: "Macro class rotation paper book with Investor and Quant risk profiles.",
};

export default function ClassPage() {
  return <ClassRotationStudio />;
}