import type { Metadata } from "next";
import { RecordsPanel } from "@/components/records/records-actions";

export const metadata: Metadata = { title: "Company records" };
export default function RecordsPage() { return <RecordsPanel />; }
