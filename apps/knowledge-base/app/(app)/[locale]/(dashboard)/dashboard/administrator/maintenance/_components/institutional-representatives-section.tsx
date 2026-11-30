import type { ReactNode } from "react";

import { InstitutionalRepresentativesCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/institutional-representatives-check";
import { getInstitutionalRepresentativeFindings } from "@/lib/data/data-integrity";

export async function InstitutionalRepresentativesSection(): Promise<ReactNode> {
	const result = await getInstitutionalRepresentativeFindings();

	return <InstitutionalRepresentativesCheck result={result} />;
}
